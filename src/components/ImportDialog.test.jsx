import { describe, it, expect } from 'vitest';
import { renderToStaticMarkup } from 'react-dom/server';
import ImportDialog from './ImportDialog.jsx';

describe('ImportDialog', () => {
  it('does not show a fit quality label when every fit result is null', () => {
    const html = renderToStaticMarkup(
      <ImportDialog
        groups={[{ name: 'brand', tokens: [{ hex: '#000000' }] }]}
        fitResults={[null, null]}
        onImportPins={() => {}}
        onImportFit={() => {}}
        onCancel={() => {}}
      />,
    );

    expect(html).not.toContain('Excellent fit');
    expect(html).not.toContain('Good fit');
    expect(html).not.toContain('Approximate fit');
  });
});
