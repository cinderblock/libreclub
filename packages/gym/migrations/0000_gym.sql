CREATE TABLE `gym_exercise` (
	`id` integer PRIMARY KEY AUTOINCREMENT NOT NULL,
	`name` text NOT NULL,
	`measure` text NOT NULL,
	`details` text DEFAULT '' NOT NULL
);
--> statement-breakpoint
CREATE UNIQUE INDEX `gym_exercise_name_idx` ON `gym_exercise` ("name" COLLATE NOCASE);--> statement-breakpoint
CREATE TABLE `gym_part` (
	`id` integer PRIMARY KEY AUTOINCREMENT NOT NULL,
	`local_date` text NOT NULL,
	`title` text NOT NULL,
	`details` text DEFAULT '' NOT NULL,
	`exercise_id` integer,
	`measure` text,
	FOREIGN KEY (`exercise_id`) REFERENCES `gym_exercise`(`id`) ON UPDATE no action ON DELETE no action,
	CONSTRAINT "gym_part_measure" CHECK("gym_part"."exercise_id" IS NULL OR "gym_part"."measure" IS NOT NULL)
);
--> statement-breakpoint
CREATE INDEX `gym_part_date_idx` ON `gym_part` (`local_date`);--> statement-breakpoint
CREATE INDEX `gym_part_exercise_idx` ON `gym_part` (`exercise_id`);--> statement-breakpoint
CREATE TABLE `gym_profile` (
	`member_id` text PRIMARY KEY NOT NULL,
	`unit` text,
	`share_results` integer DEFAULT false NOT NULL,
	FOREIGN KEY (`member_id`) REFERENCES `member`(`id`) ON UPDATE no action ON DELETE cascade
);
--> statement-breakpoint
CREATE TABLE `gym_result` (
	`id` integer PRIMARY KEY AUTOINCREMENT NOT NULL,
	`member_id` text NOT NULL,
	`part_id` integer,
	`exercise_id` integer,
	`local_date` text NOT NULL,
	`measure` text NOT NULL,
	`grams` integer,
	`reps` integer,
	`rounds` integer,
	`meters` integer,
	`milliseconds` integer,
	`scaled` integer DEFAULT false NOT NULL,
	`note` text DEFAULT '' NOT NULL,
	`score` real NOT NULL,
	`created_at` integer DEFAULT (unixepoch() * 1000) NOT NULL,
	FOREIGN KEY (`member_id`) REFERENCES `member`(`id`) ON UPDATE no action ON DELETE cascade,
	FOREIGN KEY (`part_id`) REFERENCES `gym_part`(`id`) ON UPDATE no action ON DELETE no action,
	FOREIGN KEY (`exercise_id`) REFERENCES `gym_exercise`(`id`) ON UPDATE no action ON DELETE no action,
	CONSTRAINT "gym_result_about" CHECK("gym_result"."part_id" IS NOT NULL OR "gym_result"."exercise_id" IS NOT NULL)
);
--> statement-breakpoint
CREATE UNIQUE INDEX `gym_result_part_idx` ON `gym_result` (`part_id`,`member_id`);--> statement-breakpoint
CREATE INDEX `gym_result_exercise_idx` ON `gym_result` (`exercise_id`,`member_id`);--> statement-breakpoint
CREATE INDEX `gym_result_member_idx` ON `gym_result` (`member_id`);