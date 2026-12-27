ALTER TABLE `booking` ADD `came_at` integer;--> statement-breakpoint
ALTER TABLE `session` ADD `nobody_came` integer DEFAULT false NOT NULL;