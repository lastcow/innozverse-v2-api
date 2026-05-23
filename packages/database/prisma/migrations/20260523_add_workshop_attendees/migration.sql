-- CreateTable: workshop_attendees (one row per kid per registration)
CREATE TABLE IF NOT EXISTS "workshop_attendees" (
  "id"              TEXT        NOT NULL,
  "registration_id" TEXT        NOT NULL,
  "name"            TEXT        NOT NULL,
  "age"             INTEGER,
  "grade"           TEXT,
  "created_at"      TIMESTAMPTZ NOT NULL DEFAULT CURRENT_TIMESTAMP,

  CONSTRAINT "workshop_attendees_pkey" PRIMARY KEY ("id")
);

CREATE INDEX IF NOT EXISTS "workshop_attendees_registration_id_idx"
  ON "workshop_attendees" ("registration_id");

ALTER TABLE "workshop_attendees"
  ADD CONSTRAINT "workshop_attendees_registration_id_fkey"
  FOREIGN KEY ("registration_id") REFERENCES "workshop_registrations" ("id")
  ON DELETE CASCADE ON UPDATE CASCADE;
