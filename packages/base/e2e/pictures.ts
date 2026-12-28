import type { Frame, Page } from '@playwright/test';

/** Pastes or drops a picture made on the spot, onto whatever `selector` finds. */
export const give = (
  page: Page | Frame,
  how: 'paste' | 'drop',
  selector = 'body',
  size: [number, number] = [2400, 1600],
) =>
  page.evaluate(
    async ({ how, selector, size: [w, h] }) => {
      const canvas = Object.assign(document.createElement('canvas'), { width: w, height: h });
      const context = canvas.getContext('2d')!;
      context.fillStyle = '#c2410c';
      context.fillRect(0, 0, w, h);
      context.fillStyle = '#fde68a';
      context.fillRect(w / 4, h / 4, w / 2, h / 2);
      const blob = await new Promise<Blob | null>(resolve => canvas.toBlob(resolve, 'image/png'));
      const data = new DataTransfer();
      data.items.add(new File([blob!], 'picture.png', { type: 'image/png' }));
      const about = { bubbles: true, cancelable: true };
      document
        .querySelector(selector)!
        .dispatchEvent(
          how === 'paste'
            ? new ClipboardEvent('paste', { ...about, clipboardData: data })
            : new DragEvent('drop', { ...about, dataTransfer: data }),
        );
    },
    { how, selector, size },
  );
