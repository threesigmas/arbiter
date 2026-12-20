import { useMutation, useQueryClient } from '@tanstack/react-query';
import { Link, useNavigate } from '@tanstack/react-router';
import { Plug, TriangleAlert } from 'lucide-react';
import { type SubmitEvent, useEffect, useRef, useState } from 'react';

import { PageFrame } from '@/app/PageFrame';
import { commands, type ServerInfo } from '@/bindings';
import { Fingerprint } from '@/components/data/Hash';
import { Badge } from '@/components/ui/Badge';
import { Button } from '@/components/ui/Button';
import { Card } from '@/components/ui/Card';
import { Field } from '@/components/ui/Field';
import { Notice } from '@/components/ui/Notice';
import { Presence } from '@/components/ui/Presence';
import { Spinner } from '@/components/ui/Spinner';
import { StateSwap } from '@/components/ui/StateSwap';
import { Textarea } from '@/components/ui/Textarea';
import { allow, useBootGuard } from '@/features/session/boot';
import { describeAppError, describeError, endpointLabel, type ErrorCopy } from '@/features/session/errors';
import { applyConnectionState } from '@/features/session/events';
import { useServerInfo } from '@/features/session/queries';
import { queryKeys, toAppError, unwrap } from '@/lib/ipc';

const PARSE_DELAY_MS = 300;

/** `serverSave` stored a server other than the one the operator verified. */
class PreviewMismatchError extends Error {
  constructor() {
    super('saved server differs from the preview');
    this.name = 'PreviewMismatchError';
  }
}

const PREVIEW_MISMATCH: ErrorCopy = {
  title: 'The URL changed before saving',
  message: 'Nothing was kept. Check the server and certificate fingerprint again, then save.',
};

function sameServer(a: ServerInfo, b: ServerInfo): boolean {
  return (
    a.endpoint.host === b.endpoint.host &&
    a.endpoint.port === b.endpoint.port &&
    a.endpoint.ca_fingerprint === b.endpoint.ca_fingerprint &&
    a.has_bootstrap_token === b.has_bootstrap_token
  );
}

/**
 * `/onboarding/server`: paste an `arbiter://` URL, check the preview, save,
 * connect.
 *
 * The URL can carry the bootstrap token, so it lives only in the textarea's
 * DOM node: uncontrolled, read through a ref, passed straight to
 * `serverParseUrl` / `serverSave`, and cleared after saving. It never goes
 * into React state, the query cache (no query keyed by it; the save
 * mutation's only variable is the previewed `ServerInfo`), router search
 * params, logs or storage. Only the parsed `ServerInfo` (no token, just
 * `has_bootstrap_token`) is kept.
 *
 * The preview is the trust step (the CA fingerprint becomes the TLS anchor),
 * so Save only ever stores what was previewed: any edit clears the preview
 * and disables Save until the new text is parsed, Save re-checks that the
 * text is the one that was parsed, and if `serverSave` reports a different
 * server than the preview the entry is forgotten again.
 */
export function ServerPage() {
  useBootGuard(allow.hasIdentity);
  const navigate = useNavigate();
  const queryClient = useQueryClient();
  const existing = useServerInfo().data;

  const inputRef = useRef<HTMLTextAreaElement>(null);
  const [preview, setPreview] = useState<ServerInfo | null>(null);
  const [fieldError, setFieldError] = useState<string | undefined>();
  const [parsing, setParsing] = useState(false);
  const parseSeq = useRef(0);
  const timer = useRef<number | undefined>(undefined);
  /** The exact text `preview` was parsed from (lives in a ref like the URL itself). */
  const previewedUrl = useRef<string | null>(null);

  useEffect(
    () => () => {
      window.clearTimeout(timer.current);
    },
    [],
  );

  const readUrl = () => inputRef.current?.value.trim() ?? '';

  const parseNow = async () => {
    window.clearTimeout(timer.current);
    const seq = ++parseSeq.current;
    const url = readUrl();
    previewedUrl.current = null;
    setPreview(null);
    if (url === '') {
      setFieldError(undefined);
      setParsing(false);
      return;
    }
    setParsing(true);
    try {
      const result = await commands.serverParseUrl(url);
      if (seq !== parseSeq.current) return;
      if (result.status === 'ok') {
        previewedUrl.current = url;
        setPreview(result.data);
        setFieldError(undefined);
      } else {
        setPreview(null);
        setFieldError(describeAppError(toAppError(result.error)).message);
      }
    } catch (error) {
      if (seq !== parseSeq.current) return;
      setPreview(null);
      setFieldError(describeError(error).message);
    } finally {
      if (seq === parseSeq.current) setParsing(false);
    }
  };

  const scheduleParse = () => {
    window.clearTimeout(timer.current);
    // The text changed: the preview no longer describes it. Drop it (and any
    // parse in flight for the old text) at once, not when the re-parse lands.
    parseSeq.current += 1;
    previewedUrl.current = null;
    setPreview(null);
    setFieldError(undefined);
    setParsing(readUrl() !== '');
    timer.current = window.setTimeout(() => void parseNow(), PARSE_DELAY_MS);
  };

  const save = useMutation({
    // The URL is read from the DOM inside the call; the only variable is the
    // previewed server (no token), which the stored one must match.
    mutationFn: async (expected: ServerInfo) => {
      const url = readUrl();
      if (url !== previewedUrl.current) throw new PreviewMismatchError();
      const info = await unwrap(commands.serverSave(url));
      if (!sameServer(info, expected)) {
        await commands.serverForget().catch(() => null);
        throw new PreviewMismatchError();
      }
      if (inputRef.current !== null) inputRef.current.value = '';
      parseSeq.current += 1;
      previewedUrl.current = null;
      return info;
    },
    onError: async (error) => {
      if (!(error instanceof PreviewMismatchError)) return;
      await queryClient.invalidateQueries({ queryKey: queryKeys.server });
      void parseNow();
    },
    onSuccess: async () => {
      setPreview(null);
      await queryClient.invalidateQueries({ queryKey: queryKeys.server });
      const connected = await commands.connectionConnect().catch(() => null);
      if (connected?.status === 'ok') applyConnectionState(queryClient, connected.data);
      else await queryClient.invalidateQueries({ queryKey: queryKeys.connection });
      await navigate({ to: '/connect' });
    },
  });

  const onSubmit = (event: SubmitEvent) => {
    event.preventDefault();
    if (preview === null || parsing || readUrl() !== previewedUrl.current) return;
    save.mutate(preview);
  };

  const saveError =
    save.error === null
      ? undefined
      : save.error instanceof PreviewMismatchError
        ? PREVIEW_MISMATCH
        : describeError(save.error);

  return (
    <PageFrame width="wide">
      <div className="flex flex-col gap-1">
        <h1 className="m-0 text-2xl font-semibold">Connect to a server</h1>
        <p className="m-0 text-sm text-text-secondary">Paste the Arbiter URL your server printed. It holds the address and the server certificate.</p>
      </div>
      <form onSubmit={onSubmit} className="grid gap-6 lg:grid-cols-2" noValidate>
        <div className="flex flex-col gap-4">
          <Field label="Arbiter URL" error={fieldError}>
            <Textarea
              ref={inputRef}
              mono
              rows={6}
              autoComplete="off"
              autoCorrect="off"
              autoCapitalize="off"
              spellCheck={false}
              placeholder="arbiter://host:port?cert=…"
              onInput={scheduleParse}
              onPaste={() => {
                // Let the paste land in the DOM first.
                window.setTimeout(() => void parseNow(), 0);
              }}
            />
          </Field>
          <Presence show={saveError !== undefined}>
            {saveError !== undefined && (
              <Notice tone="negative" title={saveError.title}>
                {saveError.message}
              </Notice>
            )}
          </Presence>
        </div>

        <div className="flex flex-col gap-4">
          <Card className="flex min-h-[160px] flex-col gap-4" aria-live="polite">
            {/* The preview's states cross-fade; the spinner only shows for a slow parse (show-after). */}
            <StateSwap stateKey={parsing ? 'parsing' : preview === null ? 'empty' : 'preview'} enter={parsing ? null : 'sg-state-in'}>
            {parsing ? (
              <span className="sg-loader-in flex items-center gap-2 text-sm text-text-muted">
                <Spinner label={null} /> Checking URL
              </span>
            ) : preview === null ? (
              <p className="m-0 text-sm text-text-muted">The server address and certificate fingerprint appear here.</p>
            ) : (
              <dl className="m-0 flex flex-col gap-4">
                <div className="flex flex-col gap-1">
                  <dt className="text-xs text-text-muted">Server</dt>
                  <dd className="data m-0 text-lg">{endpointLabel(preview.endpoint)}</dd>
                </div>
                <div className="flex flex-col gap-1">
                  <dt className="text-xs text-text-muted">CA certificate fingerprint (SHA-256)</dt>
                  <dd className="m-0">
                    <Fingerprint value={preview.endpoint.ca_fingerprint} full />
                  </dd>
                </div>
                {preview.has_bootstrap_token && (
                  <div className="flex flex-col gap-2">
                    <dt className="sr-only">Bootstrap token</dt>
                    <dd className="m-0 flex flex-col items-start gap-2">
                      <Badge tone="warning" icon={<TriangleAlert aria-hidden />}>
                        Bootstrap token included
                      </Badge>
                      <span className="text-sm text-text-secondary">Connecting registers this device as a new operator.</span>
                    </dd>
                  </div>
                )}
              </dl>
            )}
            </StateSwap>
          </Card>
          <p className="m-0 text-sm text-text-secondary">
            Compare the certificate fingerprint with the one shown on the server before you continue.
          </p>
          <div className="flex flex-wrap gap-2">
            <Button
              type="submit"
              variant="primary"
              size="lg"
              icon={<Plug aria-hidden />}
              disabled={preview === null || parsing}
              loading={save.isPending}
            >
              Save and connect
            </Button>
            {existing !== null && existing !== undefined && (
              <Button asChild variant="ghost" size="lg">
                <Link to="/">Cancel</Link>
              </Button>
            )}
          </div>
        </div>
      </form>
    </PageFrame>
  );
}
