ALTER TABLE `gym_part` ADD `cycle` text;--> statement-breakpoint
CREATE INDEX `gym_part_cycle_idx` ON `gym_part` (`cycle`);