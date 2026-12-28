ALTER TABLE `booking` ADD `taken_off_at` integer;--> statement-breakpoint
ALTER TABLE `member` ADD `removed` integer DEFAULT false NOT NULL;