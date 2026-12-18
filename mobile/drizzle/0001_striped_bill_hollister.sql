ALTER TABLE `imported_documents` ADD `project_id` text REFERENCES projects(id);--> statement-breakpoint
ALTER TABLE `imported_documents` ADD `format` text DEFAULT '' NOT NULL;--> statement-breakpoint
ALTER TABLE `imported_documents` ADD `title` text DEFAULT '' NOT NULL;--> statement-breakpoint
ALTER TABLE `imported_documents` ADD `document_json` text DEFAULT '' NOT NULL;--> statement-breakpoint
ALTER TABLE `imported_documents` ADD `excluded_block_ids` text DEFAULT '[]' NOT NULL;--> statement-breakpoint
ALTER TABLE `imported_documents` ADD `updated_at` integer DEFAULT 0 NOT NULL;