CREATE TABLE `club_settings` (
	`id` integer PRIMARY KEY NOT NULL,
	`name` text NOT NULL,
	`color` text NOT NULL,
	`words` text NOT NULL,
	`logo` text,
	`icon` text,
	CONSTRAINT "club_settings_single" CHECK("club_settings"."id" = 1)
);
