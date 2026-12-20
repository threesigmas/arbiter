import { render, screen } from '@testing-library/react';
import { describe, expect, it } from 'vitest';

import { Tabs, TabsContent, TabsList, TabsTrigger } from './Tabs';

describe('Tabs', () => {
  it('shows the active tab with neutral tokens, not the accent ("green is earned")', () => {
    render(
      <Tabs defaultValue="a">
        <TabsList aria-label="Demo">
          <TabsTrigger value="a">A</TabsTrigger>
          <TabsTrigger value="b">B</TabsTrigger>
        </TabsList>
        <TabsContent value="a">first</TabsContent>
        <TabsContent value="b">second</TabsContent>
      </Tabs>,
    );
    const active = screen.getByRole('tab', { selected: true });
    expect(active).toHaveTextContent('A');
    expect(active.className).not.toMatch(/accent/);
    expect(active.className).toContain('data-[state=active]:font-semibold');
    expect(active.className).toMatch(/data-\[state=active\]:shadow-\[[^\]]*var\(--text\)\]/);
  });
});
