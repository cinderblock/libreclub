/** Every kind of notice the club sends, who can get it, and whether it's emailed unless they choose otherwise. */
export const noticeKinds = {
  promoted: { for: 'member', email: true },
  offered: { for: 'member', email: true },
  cancelled: { for: 'member', email: true },
  reminder: { for: 'member', email: false },
  fixed: { for: 'member', email: false },
  minimum: { for: 'staff', email: false },
  feedback: { for: 'staff', email: true },
  problem: { for: 'owner', email: true },
} as const satisfies Record<string, { for: 'member' | 'staff' | 'owner'; email: boolean }>;

export type NoticeKind = keyof typeof noticeKinds;

/** Minutes before a session that a reminder can come. */
export const reminderTimes = [30, 60, 120, 720] as const;
