CREATE TABLE `gate_overrides` (
	`id` text PRIMARY KEY NOT NULL,
	`req_id` text NOT NULL,
	`key` text NOT NULL,
	`kind` text NOT NULL,
	`reason` text DEFAULT '' NOT NULL,
	`user_id` text NOT NULL,
	`revoked_at` integer,
	`created_at` integer NOT NULL,
	FOREIGN KEY (`req_id`) REFERENCES `requirements`(`id`) ON UPDATE no action ON DELETE cascade
);
--> statement-breakpoint
CREATE INDEX `override_req` ON `gate_overrides` (`req_id`);--> statement-breakpoint
CREATE TABLE `iterations` (
	`id` text PRIMARY KEY NOT NULL,
	`project_id` text NOT NULL,
	`name` text NOT NULL,
	`goal` text DEFAULT '' NOT NULL,
	`start_date` text,
	`end_date` text,
	`status` text DEFAULT 'planned' NOT NULL,
	`created_at` integer NOT NULL,
	FOREIGN KEY (`project_id`) REFERENCES `projects`(`id`) ON UPDATE no action ON DELETE cascade
);
--> statement-breakpoint
CREATE TABLE `kb_categories` (
	`id` text PRIMARY KEY NOT NULL,
	`project_id` text NOT NULL,
	`name` text NOT NULL,
	`description` text DEFAULT '' NOT NULL,
	`sort` integer DEFAULT 0 NOT NULL,
	`system` integer DEFAULT false NOT NULL,
	`created_at` integer NOT NULL,
	FOREIGN KEY (`project_id`) REFERENCES `projects`(`id`) ON UPDATE no action ON DELETE cascade
);
--> statement-breakpoint
CREATE TABLE `repo_files` (
	`id` integer PRIMARY KEY AUTOINCREMENT NOT NULL,
	`repo_id` text NOT NULL,
	`path` text NOT NULL,
	`size` integer NOT NULL,
	`content` text NOT NULL,
	FOREIGN KEY (`repo_id`) REFERENCES `repos`(`id`) ON UPDATE no action ON DELETE cascade
);
--> statement-breakpoint
CREATE UNIQUE INDEX `repo_file_path` ON `repo_files` (`repo_id`,`path`);--> statement-breakpoint
CREATE TABLE `repos` (
	`id` text PRIMARY KEY NOT NULL,
	`project_id` text NOT NULL,
	`name` text NOT NULL,
	`url` text NOT NULL,
	`branch` text DEFAULT 'main' NOT NULL,
	`description` text DEFAULT '' NOT NULL,
	`status` text DEFAULT 'pending' NOT NULL,
	`commit` text,
	`file_count` integer DEFAULT 0 NOT NULL,
	`error` text,
	`last_synced_at` integer,
	`created_at` integer NOT NULL,
	FOREIGN KEY (`project_id`) REFERENCES `projects`(`id`) ON UPDATE no action ON DELETE cascade
);
--> statement-breakpoint
CREATE TABLE `req_refs` (
	`req_id` text NOT NULL,
	`kind` text NOT NULL,
	`ref_id` text NOT NULL,
	`note` text DEFAULT '' NOT NULL,
	`created_by` text NOT NULL,
	`created_at` integer NOT NULL,
	PRIMARY KEY(`req_id`, `kind`, `ref_id`),
	FOREIGN KEY (`req_id`) REFERENCES `requirements`(`id`) ON UPDATE no action ON DELETE cascade
);
--> statement-breakpoint
CREATE TABLE `skills` (
	`id` text PRIMARY KEY NOT NULL,
	`project_id` text NOT NULL,
	`name` text NOT NULL,
	`description` text DEFAULT '' NOT NULL,
	`content` text DEFAULT '' NOT NULL,
	`created_by` text NOT NULL,
	`created_at` integer NOT NULL,
	`updated_at` integer NOT NULL,
	FOREIGN KEY (`project_id`) REFERENCES `projects`(`id`) ON UPDATE no action ON DELETE cascade
);
--> statement-breakpoint
ALTER TABLE `channels` ADD `description` text DEFAULT '' NOT NULL;--> statement-breakpoint
ALTER TABLE `channels` ADD `created_by` text;--> statement-breakpoint
ALTER TABLE `channels` ADD `archived_at` integer;--> statement-breakpoint
ALTER TABLE `gate_rules` ADD `auto_ratio` text;--> statement-breakpoint
ALTER TABLE `gate_rules` ADD `custom_checks` text;--> statement-breakpoint
ALTER TABLE `gate_rules` ADD `allow_waiver` integer DEFAULT true NOT NULL;--> statement-breakpoint
ALTER TABLE `messages` ADD `reply_to` text;--> statement-breakpoint
ALTER TABLE `messages` ADD `kb_refs` text DEFAULT '[]' NOT NULL;--> statement-breakpoint
INSERT INTO `iterations` (`id`, `project_id`, `name`, `status`, `created_at`)
SELECT lower(hex(randomblob(6))), `project_id`, `it`, 'planned', CAST(strftime('%s','now') AS INTEGER) * 1000 FROM (
  SELECT `project_id`, `iteration` AS `it` FROM `requirements` WHERE `iteration` IS NOT NULL AND `iteration` <> ''
  UNION SELECT `project_id`, `iteration` FROM `features` WHERE `iteration` IS NOT NULL AND `iteration` <> ''
);
--> statement-breakpoint
UPDATE `requirements` SET `iteration` = (SELECT i.`id` FROM `iterations` i WHERE i.`project_id` = `requirements`.`project_id` AND i.`name` = `requirements`.`iteration`) WHERE `iteration` IS NOT NULL AND `iteration` <> '';
--> statement-breakpoint
UPDATE `features` SET `iteration` = (SELECT i.`id` FROM `iterations` i WHERE i.`project_id` = `features`.`project_id` AND i.`name` = `features`.`iteration`) WHERE `iteration` IS NOT NULL AND `iteration` <> '';
--> statement-breakpoint
INSERT INTO `kb_categories` (`id`, `project_id`, `name`, `description`, `sort`, `system`, `created_at`)
SELECT lower(hex(randomblob(6))), p.`id`, d.`n`, d.`dsc`, d.`s`, d.`sys`, CAST(strftime('%s','now') AS INTEGER) * 1000
FROM `projects` p, (
  SELECT '业务规范' AS `n`, '业务流程、规则口径、合规要求' AS `dsc`, 1 AS `s`, 0 AS `sys`
  UNION ALL SELECT '技术规范', '架构约定、编码规范、技术选型', 2, 0
  UNION ALL SELECT '接口文档', '对内对外接口契约', 3, 0
  UNION ALL SELECT '偏差记录', '验收打回时自动记录的偏差，供智能体复盘', 99, 1
) d;
--> statement-breakpoint
INSERT INTO `kb_categories` (`id`, `project_id`, `name`, `sort`, `system`, `created_at`)
SELECT lower(hex(randomblob(6))), k.`project_id`, k.`category`, 50, 0, CAST(strftime('%s','now') AS INTEGER) * 1000
FROM (SELECT DISTINCT `project_id`, `category` FROM `kb_docs`) k
WHERE NOT EXISTS (SELECT 1 FROM `kb_categories` c WHERE c.`project_id` = k.`project_id` AND c.`name` = k.`category`);
--> statement-breakpoint
CREATE VIRTUAL TABLE `code_fts` USING fts5(path, content, content='repo_files', content_rowid='id', tokenize='trigram');
--> statement-breakpoint
CREATE TRIGGER `code_ai` AFTER INSERT ON `repo_files` BEGIN
  INSERT INTO code_fts(rowid, path, content) VALUES (new.id, new.path, new.content);
END;
--> statement-breakpoint
CREATE TRIGGER `code_ad` AFTER DELETE ON `repo_files` BEGIN
  INSERT INTO code_fts(code_fts, rowid, path, content) VALUES ('delete', old.id, old.path, old.content);
END;
--> statement-breakpoint
CREATE TRIGGER `code_au` AFTER UPDATE ON `repo_files` BEGIN
  INSERT INTO code_fts(code_fts, rowid, path, content) VALUES ('delete', old.id, old.path, old.content);
  INSERT INTO code_fts(rowid, path, content) VALUES (new.id, new.path, new.content);
END;
