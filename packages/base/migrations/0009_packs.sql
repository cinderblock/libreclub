CREATE TABLE `pack` (
	`id` integer PRIMARY KEY AUTOINCREMENT NOT NULL,
	`member_id` text NOT NULL,
	`name` text NOT NULL,
	`kind` text NOT NULL,
	`uses` integer NOT NULL,
	`ends_on` text,
	`created_at` integer NOT NULL,
	FOREIGN KEY (`member_id`) REFERENCES `member`(`id`) ON UPDATE no action ON DELETE cascade,
	CONSTRAINT "pack_uses" CHECK("pack"."uses" > 0)
);
--> statement-breakpoint
CREATE INDEX `pack_member_idx` ON `pack` (`member_id`);--> statement-breakpoint
CREATE TABLE `pack_rule` (
	`kind` text PRIMARY KEY NOT NULL
);
--> statement-breakpoint
CREATE TABLE `pack_type` (
	`id` integer PRIMARY KEY AUTOINCREMENT NOT NULL,
	`name` text NOT NULL,
	`kind` text NOT NULL,
	`uses` integer NOT NULL,
	`days` integer,
	CONSTRAINT "pack_type_numbers" CHECK("pack_type"."uses" > 0 AND ("pack_type"."days" IS NULL OR "pack_type"."days" > 0))
);
--> statement-breakpoint
ALTER TABLE `booking` ADD `pack_id` integer REFERENCES pack(id) ON DELETE set null;--> statement-breakpoint
CREATE INDEX `booking_pack_idx` ON `booking` (`pack_id`);