CREATE VIRTUAL TABLE `kb_fts` USING fts5(name, content_text, content='kb_docs', content_rowid='rowid', tokenize='trigram');
--> statement-breakpoint
CREATE TRIGGER `kb_ai` AFTER INSERT ON `kb_docs` BEGIN
  INSERT INTO kb_fts(rowid, name, content_text) VALUES (new.rowid, new.name, new.content_text);
END;
--> statement-breakpoint
CREATE TRIGGER `kb_au` AFTER UPDATE ON `kb_docs` BEGIN
  INSERT INTO kb_fts(kb_fts, rowid, name, content_text) VALUES('delete', old.rowid, old.name, old.content_text);
  INSERT INTO kb_fts(rowid, name, content_text) VALUES (new.rowid, new.name, new.content_text);
END;
--> statement-breakpoint
CREATE TRIGGER `kb_ad` AFTER DELETE ON `kb_docs` BEGIN
  INSERT INTO kb_fts(kb_fts, rowid, name, content_text) VALUES('delete', old.rowid, old.name, old.content_text);
END;
