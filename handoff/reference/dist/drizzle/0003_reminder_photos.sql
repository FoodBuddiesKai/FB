-- Keep the optional attachment in the same atomic insert as the message.
ALTER TABLE hall_entries ADD COLUMN photo BLOB
  CHECK (photo IS NULL OR (kind = 'message' AND typeof(photo) = 'blob' AND length(photo) BETWEEN 1 AND 358400));
