CREATE TABLE `notice_choice` (
	`member_id` text NOT NULL,
	`kind` text NOT NULL,
	`push` integer NOT NULL,
	`email` integer NOT NULL,
	PRIMARY KEY(`member_id`, `kind`),
	FOREIGN KEY (`member_id`) REFERENCES `member`(`id`) ON UPDATE no action ON DELETE cascade
);
--> statement-breakpoint
CREATE TABLE `push_device` (
	`endpoint` text PRIMARY KEY NOT NULL,
	`p256dh` text NOT NULL,
	`auth` text NOT NULL,
	`auth_session_id` text NOT NULL,
	`created_at` integer DEFAULT (unixepoch() * 1000) NOT NULL,
	FOREIGN KEY (`auth_session_id`) REFERENCES `auth_session`(`id`) ON UPDATE no action ON DELETE cascade
);
--> statement-breakpoint
CREATE INDEX `push_device_session_idx` ON `push_device` (`auth_session_id`);--> statement-breakpoint
CREATE TABLE `push_keys` (
	`id` integer PRIMARY KEY NOT NULL,
	`public_key` text NOT NULL,
	`private_key` text NOT NULL,
	CONSTRAINT "push_keys_single" CHECK("push_keys"."id" = 1)
);
--> statement-breakpoint
CREATE TABLE `report` (
	`id` integer PRIMARY KEY AUTOINCREMENT NOT NULL,
	`member_id` text NOT NULL,
	`session_id` integer,
	`topic` text,
	`text` text NOT NULL,
	`created_at` integer NOT NULL,
	`done_at` integer,
	FOREIGN KEY (`member_id`) REFERENCES `member`(`id`) ON UPDATE no action ON DELETE cascade,
	FOREIGN KEY (`session_id`) REFERENCES `session`(`id`) ON UPDATE no action ON DELETE cascade,
	CONSTRAINT "report_about" CHECK(("report"."session_id" IS NULL) <> ("report"."topic" IS NULL))
);
--> statement-breakpoint
CREATE INDEX `report_created_idx` ON `report` (`created_at`);--> statement-breakpoint
CREATE INDEX `report_session_idx` ON `report` (`session_id`);--> statement-breakpoint
ALTER TABLE `booking` ADD `reminded_at` integer;--> statement-breakpoint
ALTER TABLE `club_settings` ADD `app_icon` text;--> statement-breakpoint
ALTER TABLE `club_settings` ADD `offer_minutes` integer DEFAULT 60 NOT NULL;--> statement-breakpoint
ALTER TABLE `member` ADD `reminder_minutes` integer DEFAULT 60 NOT NULL;--> statement-breakpoint
ALTER TABLE `session` ADD `minimum` integer;--> statement-breakpoint
ALTER TABLE `session` ADD `minimum_told_at` integer;--> statement-breakpoint
ALTER TABLE `session` ADD `cancel_reason` text;--> statement-breakpoint
ALTER TABLE `session_template` ADD `minimum` integer;