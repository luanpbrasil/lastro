-- "Recently analysed" shows a video only when its title and description read as economics or politics (`topic`, the
-- topic classifier's verdict, worked out once) and one of its cards is linked to the knowledge graph (`listed`).
-- Videos analysed before this start unlisted: scripts/stored-cards.ts writes the SQL that lists those that qualify.
ALTER TABLE videos ADD COLUMN topic INTEGER;
ALTER TABLE videos ADD COLUMN listed INTEGER NOT NULL DEFAULT 0;
CREATE INDEX videos_by_listed ON videos (listed, analysed_at);

-- A session the viewer started for a video the classifier didn't recognise ("analyse anyway"): it never lists the video.
ALTER TABLE sessions ADD COLUMN unlisted INTEGER NOT NULL DEFAULT 0;
