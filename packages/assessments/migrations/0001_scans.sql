ALTER TABLE `assessment` ADD `scan` text;--> statement-breakpoint
CREATE UNIQUE INDEX `assessment_scan_idx` ON `assessment` (`member_id`,`scan`);