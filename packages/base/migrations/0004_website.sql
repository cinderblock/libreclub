CREATE TABLE `website` (
	`id` integer PRIMARY KEY NOT NULL,
	`draft` text NOT NULL,
	`version` integer DEFAULT 1 NOT NULL,
	`published` text,
	`page` text,
	`page_build` text,
	`page_version` integer DEFAULT 1 NOT NULL,
	CONSTRAINT "website_single" CHECK("website"."id" = 1)
);
