export interface NoticeRule {
  for: 'member' | 'staff' | 'owner';
  /** Whether it's emailed unless they choose otherwise. */
  email: boolean;
}

/** Every kind of notice the club sends. A module can add its own. */
export const noticeKinds = {
  promoted: { for: 'member', email: true },
  offered: { for: 'member', email: true },
  added: { for: 'member', email: true },
  cancelled: { for: 'member', email: true },
  reminder: { for: 'member', email: false },
  fixed: { for: 'member', email: true },
  minimum: { for: 'staff', email: false },
  feedback: { for: 'staff', email: true },
  problem: { for: 'owner', email: true },
} as const satisfies Record<string, NoticeRule>;

export type NoticeKind = keyof typeof noticeKinds;

/** Minutes before a session that a reminder can come. */
export const reminderTimes = [30, 60, 120, 720] as const;
