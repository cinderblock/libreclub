CREATE TABLE `training_booking` (
	`id` integer PRIMARY KEY AUTOINCREMENT NOT NULL,
	`coach_id` text NOT NULL,
	`member_id` text NOT NULL,
	`local_date` text NOT NULL,
	`starts_at` integer NOT NULL,
	`ends_at` integer NOT NULL,
	`people` integer NOT NULL,
	`note` text DEFAULT '' NOT NULL,
	`status` text NOT NULL,
	`created_at` integer NOT NULL,
	`changed_at` integer,
	FOREIGN KEY (`coach_id`) REFERENCES `member`(`id`) ON UPDATE no action ON DELETE cascade,
	FOREIGN KEY (`member_id`) REFERENCES `member`(`id`) ON UPDATE no action ON DELETE cascade
);
--> statement-breakpoint
CREATE INDEX `training_booking_coach_idx` ON `training_booking` (`coach_id`,`starts_at`);--> statement-breakpoint
CREATE INDEX `training_booking_member_idx` ON `training_booking` (`member_id`,`starts_at`);--> statement-breakpoint
CREATE TABLE `training_coach` (
	`member_id` text PRIMARY KEY NOT NULL,
	`offers` integer DEFAULT false NOT NULL,
	`minutes` integer DEFAULT 60 NOT NULL,
	`most_people` integer DEFAULT 1 NOT NULL,
	`asks_first` integer DEFAULT true NOT NULL,
	`notice_hours` integer DEFAULT 24 NOT NULL,
	`note` text DEFAULT '' NOT NULL,
	FOREIGN KEY (`member_id`) REFERENCES `member`(`id`) ON UPDATE no action ON DELETE cascade,
	CONSTRAINT "training_coach_numbers" CHECK("training_coach"."minutes" > 0 AND "training_coach"."most_people" > 0 AND "training_coach"."notice_hours" >= 0)
);
--> statement-breakpoint
CREATE TABLE `training_day_off` (
	`coach_id` text NOT NULL,
	`local_date` text NOT NULL,
	PRIMARY KEY(`coach_id`, `local_date`),
	FOREIGN KEY (`coach_id`) REFERENCES `training_coach`(`member_id`) ON UPDATE no action ON DELETE cascade
);
--> statement-breakpoint
CREATE TABLE `training_hours` (
	`id` integer PRIMARY KEY AUTOINCREMENT NOT NULL,
	`coach_id` text NOT NULL,
	`weekday` integer NOT NULL,
	`starts` integer NOT NULL,
	`ends` integer NOT NULL,
	FOREIGN KEY (`coach_id`) REFERENCES `training_coach`(`member_id`) ON UPDATE no action ON DELETE cascade,
	CONSTRAINT "training_hours_order" CHECK("training_hours"."starts" < "training_hours"."ends")
);
--> statement-breakpoint
CREATE INDEX `training_hours_coach_idx` ON `training_hours` (`coach_id`);