ALTER TABLE `runs` ADD `client_id` text REFERENCES clients(id);--> statement-breakpoint
ALTER TABLE `runs` ADD `kind` text DEFAULT '' NOT NULL;--> statement-breakpoint
ALTER TABLE `runs` ADD `input` text DEFAULT '' NOT NULL;--> statement-breakpoint
ALTER TABLE `runs` ADD `server_job_id` text DEFAULT '' NOT NULL;--> statement-breakpoint
ALTER TABLE `runs` ADD `steps_json` text DEFAULT '[]' NOT NULL;--> statement-breakpoint
ALTER TABLE `runs` ADD `progress_percent` integer DEFAULT 0 NOT NULL;--> statement-breakpoint
ALTER TABLE `runs` ADD `progress_label` text DEFAULT '' NOT NULL;--> statement-breakpoint
ALTER TABLE `runs` ADD `error` text DEFAULT '' NOT NULL;--> statement-breakpoint
ALTER TABLE `runs` ADD `result_text` text DEFAULT '' NOT NULL;--> statement-breakpoint
ALTER TABLE `runs` ADD `full_text` text DEFAULT '' NOT NULL;--> statement-breakpoint
ALTER TABLE `runs` ADD `manual_checks_json` text DEFAULT '[]' NOT NULL;--> statement-breakpoint
ALTER TABLE `runs` ADD `updated_at` integer DEFAULT 0 NOT NULL;--> statement-breakpoint
CREATE INDEX `runs_client_idx` ON `runs` (`client_id`);