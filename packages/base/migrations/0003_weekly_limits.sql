ALTER TABLE `booking` ADD `counts` integer DEFAULT false NOT NULL;--> statement-breakpoint
ALTER TABLE `booking` ADD `free_cancel` integer DEFAULT false NOT NULL;--> statement-breakpoint
ALTER TABLE `club_settings` ADD `cancel_hours` integer DEFAULT 24 NOT NULL;--> statement-breakpoint
ALTER TABLE `member` ADD `weekly_limit` integer;--> statement-breakpoint
ALTER TABLE `member` ADD `week_start` integer DEFAULT 1 NOT NULL;