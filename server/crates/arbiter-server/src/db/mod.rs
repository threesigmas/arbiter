use diesel::{Connection as _, SqliteConnection, connection::SimpleConnection as _};
use diesel_async::{
    AsyncConnection, SimpleAsyncConnection,
    pooled_connection::{AsyncDieselConnectionManager, ManagerConfig},
    sync_connection_wrapper::SyncConnectionWrapper,
};
use diesel_migrations::{EmbeddedMigrations, MigrationHarness, embed_migrations};
use thiserror::Error;
use tracing::info;

pub mod models;
pub mod schema;
#[cfg(test)]
pub mod test_fixtures;

pub type DatabaseConnection = SyncConnectionWrapper<SqliteConnection>;
pub type DatabasePool = diesel_async::pooled_connection::bb8::Pool<DatabaseConnection>;
pub type PoolInitError = diesel_async::pooled_connection::PoolError;
pub type PoolError = diesel_async::pooled_connection::bb8::RunError;

static DB_FILE: &str = "arbiter.sqlite";

const MIGRATIONS: EmbeddedMigrations = embed_migrations!("migrations");

#[derive(Error, Debug)]
pub enum DatabaseSetupError {
    #[error(transparent)]
    ConcurrencySetup(diesel::result::Error),

    #[error(transparent)]
    Connection(diesel::ConnectionError),

    #[error("Failed to determine home directory")]
    HomeDir(std::io::Error),

    #[error(transparent)]
    Migration(Box<dyn std::error::Error + Send + Sync>),

    #[error(transparent)]
    Pool(#[from] PoolInitError),
}

#[derive(Error, Debug)]
pub enum DatabaseError {
    #[error("Database query error")]
    Connection(#[from] diesel::result::Error),

    #[error("Database connection error")]
    Pool(#[from] PoolError),
}

#[tracing::instrument(level = "info")]
fn database_path() -> Result<std::path::PathBuf, DatabaseSetupError> {
    let arbiter_home = arbiter_proto::home_path().map_err(DatabaseSetupError::HomeDir)?;

    let db_path = arbiter_home.join(DB_FILE);

    Ok(db_path)
}

/// Connection-scoped pragmas.
///
/// `SQLite` keeps these per database connection and does not store them in
/// the database file, so every connection has to set them itself: the one-off
/// migration connection in [`initialize_database`] and every pooled
/// connection opened by [`create_pool`].
///
/// - `busy_timeout`: sleep up to 9 s while the database is locked instead of
///   failing with `SQLITE_BUSY`.
/// - `foreign_keys`: off unless `SQLite` was compiled with
///   `SQLITE_DEFAULT_FOREIGN_KEYS=1`. Without it no `REFERENCES` clause,
///   `ON DELETE RESTRICT` or `ON DELETE CASCADE` is enforced.
/// - `secure_delete`: overwrite deleted content with zeros so it cannot be
///   recovered from the file. The default depends on how the linked `SQLite`
///   was compiled.
/// - `synchronous = NORMAL`: in WAL mode fsync only at checkpoints. The
///   database stays consistent; a power loss may drop the latest commits.
/// - `wal_autocheckpoint`: write WAL changes back every 1000 pages, for an
///   average 1 MB WAL file. May affect readers if the number is increased.
///
/// See <https://www.sqlite.org/pragma.html> and
/// <https://fractaledmind.github.io/2023/09/07/enhancing-rails-sqlite-fine-tuning/>.
const CONNECTION_PRAGMAS: &str = "
    PRAGMA busy_timeout = 9000;
    PRAGMA foreign_keys = ON;
    PRAGMA secure_delete = ON;
    PRAGMA synchronous = NORMAL;
    PRAGMA wal_autocheckpoint = 1000;
";

/// Database-file settings, applied once at startup before the migrations.
///
/// - `auto_vacuum = FULL`: better space reclamation. Stored in the database
///   header, and only takes effect if set before the first table is created.
/// - `wal_checkpoint(TRUNCATE)`: free space by truncating a possibly large
///   WAL file left over from the last run.
///
/// `journal_mode = WAL` is persistent too; it is set by the pool's
/// connection setup in [`create_pool`].
const FILE_PRAGMAS: &str = "
    PRAGMA auto_vacuum = FULL;
    PRAGMA wal_checkpoint(TRUNCATE);
";

#[tracing::instrument(level = "info", skip(url))]
fn initialize_database(url: &str) -> Result<(), DatabaseSetupError> {
    let mut conn = SqliteConnection::establish(url).map_err(DatabaseSetupError::Connection)?;

    conn.batch_execute(CONNECTION_PRAGMAS)
        .and_then(|()| conn.batch_execute(FILE_PRAGMAS))
        .map_err(DatabaseSetupError::ConcurrencySetup)?;

    conn.run_pending_migrations(MIGRATIONS)
        .map_err(DatabaseSetupError::Migration)?;

    info!(%url, "Database initialized successfully");

    Ok(())
}

#[tracing::instrument(level = "info")]
/// Creates a connection pool for the `SQLite` database.
///
/// # Panics
/// Panics if the database path is not valid UTF-8.
pub async fn create_pool(url: Option<&str>) -> Result<DatabasePool, DatabaseSetupError> {
    let database_url = url.map(String::from).unwrap_or(
        database_path()?
            .to_str()
            .expect("database path is not valid UTF-8")
            .to_owned(),
    );

    initialize_database(&database_url)?;

    let mut config = ManagerConfig::default();
    config.custom_setup = Box::new(|url| {
        Box::pin(async move {
            let mut conn = DatabaseConnection::establish(url).await?;

            conn.batch_execute(CONNECTION_PRAGMAS)
                .await
                .map_err(diesel::ConnectionError::CouldntSetupConfiguration)?;
            // better write-concurrency
            conn.batch_execute("PRAGMA journal_mode = WAL;")
                .await
                .map_err(diesel::ConnectionError::CouldntSetupConfiguration)?;

            Ok(conn)
        })
    });

    let pool = DatabasePool::builder()
        .build(AsyncDieselConnectionManager::new_with_config(
            database_url,
            config,
        ))
        .await?;

    Ok(pool)
}

#[mutants::skip]
#[expect(clippy::missing_panics_doc, reason = "Tests oriented function")]
/// Creates a test database pool with a temporary `SQLite` database file.
pub async fn create_test_pool() -> DatabasePool {
    use rand::distr::{Alphanumeric, SampleString as _};

    let tempfile_name = Alphanumeric.sample_string(&mut rand::rng(), 16);

    let file = std::env::temp_dir().join(tempfile_name);
    let url = file
        .to_str()
        .expect("temp file path is not valid UTF-8")
        .to_owned();

    create_pool(Some(&url))
        .await
        .expect("Failed to create test database pool")
}

#[cfg(test)]
mod tests {
    use diesel::{QueryableByName, sql_types::Integer};
    use diesel_async::RunQueryDsl as _;

    use super::{DatabaseConnection, create_test_pool};

    #[derive(QueryableByName)]
    struct PragmaValue {
        #[diesel(sql_type = Integer)]
        value: i32,
    }

    async fn pragma(conn: &mut DatabaseConnection, name: &str) -> i32 {
        diesel::sql_query(format!("SELECT (SELECT * FROM pragma_{name}()) AS value"))
            .get_result::<PragmaValue>(conn)
            .await
            .expect("read pragma")
            .value
    }

    /// Connection-scoped pragmas must hold on every pooled connection, not
    /// only on the connection that ran the migrations.
    #[tokio::test]
    async fn pooled_connections_enforce_connection_pragmas() {
        let pool = create_test_pool().await;

        // Hold every connection at once so the pool has to open distinct ones.
        let mut held = Vec::new();
        for _ in 0..4 {
            held.push(pool.get().await.expect("pool connection"));
        }

        for conn in &mut held {
            assert_eq!(pragma(conn, "foreign_keys").await, 1, "foreign_keys");
            assert_eq!(pragma(conn, "secure_delete").await, 1, "secure_delete");
            // NORMAL
            assert_eq!(pragma(conn, "synchronous").await, 1, "synchronous");
            assert_eq!(pragma(conn, "busy_timeout").await, 9000, "busy_timeout");
        }
    }

    /// `auto_vacuum` is a file-level setting and must survive into the pool.
    #[tokio::test]
    async fn database_file_uses_full_auto_vacuum() {
        let pool = create_test_pool().await;
        let mut conn = pool.get().await.expect("pool connection");

        // FULL
        assert_eq!(pragma(&mut conn, "auto_vacuum").await, 1);
    }
}
