import { Stack } from '@mantine/core';
import { Component, createRef, type ReactNode } from 'react';

const TIMING = { duration: 280, easing: 'cubic-bezier(0.2, 0, 0, 1)' };

interface Seen {
  node: HTMLElement;
  /** Where it belongs, whatever it's doing now. */
  rest: { x: number; y: number };
  /** Where it appears, which differs while it's moving. */
  now: { x: number; y: number };
  width: number;
}

type Snapshot = Map<string, Seen> | null;

/**
 * A stack whose marked parts glide to their new places when it changes. Mark a part with `data-motion`,
 * unique within the stack and never inside another marked part. A part that moves to another list keeps
 * its mark, so it slides across.
 *
 * A class, because only `getSnapshotBeforeUpdate` can measure the page just before React changes it.
 */
export class ListMotion extends Component<{ children: ReactNode }> {
  private root = createRef<HTMLDivElement>();
  private leaving = createRef<HTMLDivElement>();

  private measure() {
    const seen = new Map<string, Seen>();
    const root = this.root.current!;
    const origin = root.getBoundingClientRect();
    for (const node of root.querySelectorAll<HTMLElement>('[data-motion]')) {
      const box = node.getBoundingClientRect();
      seen.set(node.dataset.motion!, {
        node,
        rest: { x: node.offsetLeft, y: node.offsetTop },
        now: { x: box.left - origin.left, y: box.top - origin.top },
        width: box.width,
      });
    }
    return seen;
  }

  override getSnapshotBeforeUpdate(): Snapshot {
    return matchMedia('(prefers-reduced-motion: reduce)').matches ? null : this.measure();
  }

  override componentDidUpdate(_props: unknown, _state: unknown, before: Snapshot) {
    if (!before) return;
    const after = this.measure();
    for (const [mark, { node, rest }] of after) {
      const old = before.get(mark);
      if (!old) {
        // Ends at the row's own opacity, which is lower until the server has answered.
        node.animate([{ opacity: 0, transform: 'translateY(-6px)', offset: 0 }], TIMING);
      } else if (old.rest.x !== rest.x || old.rest.y !== rest.y) {
        // It may still be on its way somewhere else, so it sets off from where it appears.
        for (const animation of node.getAnimations()) animation.cancel();
        const from = `translate(${old.now.x - rest.x}px, ${old.now.y - rest.y}px)`;
        node.animate({ transform: [from, 'none'] }, TIMING);
      }
    }
    for (const [mark, old] of before) if (!after.has(mark)) this.fadeOut(old);
  }

  /** React has already removed the real one, so a copy fades in its place. */
  private fadeOut({ node, now, width }: Seen) {
    const copy = node.cloneNode(true) as HTMLElement;
    copy.removeAttribute('data-motion');
    copy.inert = true;
    Object.assign(copy.style, {
      position: 'absolute',
      left: `${now.x}px`,
      top: `${now.y}px`,
      width: `${width}px`,
      margin: '0',
    });
    this.leaving.current!.appendChild(copy);
    copy
      .animate({ opacity: [1, 0], transform: ['none', 'translateX(12px)'] }, { ...TIMING, fill: 'forwards' })
      .addEventListener('finish', () => copy.remove());
  }

  override render() {
    return (
      <Stack ref={this.root} pos="relative">
        {this.props.children}
        <div
          ref={this.leaving}
          aria-hidden
          style={{ position: 'absolute', inset: 0, pointerEvents: 'none', listStyle: 'none' }}
        />
      </Stack>
    );
  }
}
