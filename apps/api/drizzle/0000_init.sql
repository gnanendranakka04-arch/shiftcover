CREATE TABLE "audit_events" (
	"id" bigserial PRIMARY KEY NOT NULL,
	"unit_id" text NOT NULL,
	"actor_id" text NOT NULL,
	"event" text NOT NULL,
	"cover_id" uuid,
	"subject_staff_id" text,
	"details" jsonb DEFAULT '{}'::jsonb NOT NULL,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	CONSTRAINT "audit_event_check" CHECK ("audit_events"."event" in ('cover.requested', 'cover.accepted', 'cover.declined', 'cover.return_requested', 'cover.return_confirmed', 'assignments.updated', 'demo.reset'))
);
--> statement-breakpoint
CREATE TABLE "cover_periods" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"unit_id" text NOT NULL,
	"requester_id" text NOT NULL,
	"coverer_id" text NOT NULL,
	"status" text NOT NULL,
	"requested_at" timestamp with time zone DEFAULT now() NOT NULL,
	"responded_at" timestamp with time zone,
	"return_requested_at" timestamp with time zone,
	"return_preview_version" text,
	"ended_at" timestamp with time zone,
	CONSTRAINT "cover_not_self" CHECK ("cover_periods"."requester_id" <> "cover_periods"."coverer_id"),
	CONSTRAINT "cover_status_check" CHECK ("cover_periods"."status" in ('requested', 'declined', 'active', 'return_pending', 'ended')),
	CONSTRAINT "cover_status_timestamps" CHECK (("cover_periods"."status" = 'requested' and "cover_periods"."responded_at" is null)
        or ("cover_periods"."status" = 'declined' and "cover_periods"."responded_at" is not null and "cover_periods"."return_requested_at" is null)
        or ("cover_periods"."status" = 'active' and "cover_periods"."responded_at" is not null and "cover_periods"."return_requested_at" is null and "cover_periods"."ended_at" is null)
        or ("cover_periods"."status" = 'return_pending' and "cover_periods"."return_requested_at" is not null and "cover_periods"."ended_at" is null)
        or ("cover_periods"."status" = 'ended' and "cover_periods"."return_requested_at" is not null and "cover_periods"."ended_at" is not null))
);
--> statement-breakpoint
CREATE TABLE "cover_rooms" (
	"cover_id" uuid NOT NULL,
	"unit_id" text NOT NULL,
	"room" integer NOT NULL,
	CONSTRAINT "cover_rooms_cover_id_room_pk" PRIMARY KEY("cover_id","room")
);
--> statement-breakpoint
CREATE TABLE "idempotency_keys" (
	"actor_id" text NOT NULL,
	"key" text NOT NULL,
	"route" text NOT NULL,
	"request_hash" text NOT NULL,
	"status_code" integer,
	"response" jsonb,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	CONSTRAINT "idempotency_keys_actor_id_key_pk" PRIMARY KEY("actor_id","key"),
	CONSTRAINT "idempotency_key_length" CHECK (char_length("idempotency_keys"."key") between 8 and 128)
);
--> statement-breakpoint
CREATE TABLE "regular_assignments" (
	"unit_id" text NOT NULL,
	"staff_id" text NOT NULL,
	"room" integer NOT NULL,
	"assigned_at" timestamp with time zone DEFAULT now() NOT NULL,
	CONSTRAINT "regular_assignments_staff_id_room_pk" PRIMARY KEY("staff_id","room")
);
--> statement-breakpoint
CREATE TABLE "rooms" (
	"unit_id" text NOT NULL,
	"number" integer NOT NULL,
	CONSTRAINT "rooms_unit_id_number_pk" PRIMARY KEY("unit_id","number"),
	CONSTRAINT "rooms_number_check" CHECK ("rooms"."number" between 1 and 9999)
);
--> statement-breakpoint
CREATE TABLE "sessions" (
	"token_hash" text PRIMARY KEY NOT NULL,
	"staff_id" text NOT NULL,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	"expires_at" timestamp with time zone NOT NULL,
	"revoked_at" timestamp with time zone
);
--> statement-breakpoint
CREATE TABLE "staff" (
	"id" text PRIMARY KEY NOT NULL,
	"unit_id" text NOT NULL,
	"name" text NOT NULL,
	"role" text NOT NULL,
	CONSTRAINT "staff_id_unit_unique" UNIQUE("id","unit_id"),
	CONSTRAINT "staff_role_check" CHECK ("staff"."role" in ('carer', 'lead'))
);
--> statement-breakpoint
CREATE TABLE "units" (
	"id" text PRIMARY KEY NOT NULL,
	"name" text NOT NULL
);
--> statement-breakpoint
ALTER TABLE "audit_events" ADD CONSTRAINT "audit_events_cover_id_cover_periods_id_fk" FOREIGN KEY ("cover_id") REFERENCES "public"."cover_periods"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "audit_events" ADD CONSTRAINT "audit_events_actor_id_unit_id_staff_id_unit_id_fk" FOREIGN KEY ("actor_id","unit_id") REFERENCES "public"."staff"("id","unit_id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "audit_events" ADD CONSTRAINT "audit_events_subject_staff_id_unit_id_staff_id_unit_id_fk" FOREIGN KEY ("subject_staff_id","unit_id") REFERENCES "public"."staff"("id","unit_id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "cover_periods" ADD CONSTRAINT "cover_periods_requester_id_unit_id_staff_id_unit_id_fk" FOREIGN KEY ("requester_id","unit_id") REFERENCES "public"."staff"("id","unit_id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "cover_periods" ADD CONSTRAINT "cover_periods_coverer_id_unit_id_staff_id_unit_id_fk" FOREIGN KEY ("coverer_id","unit_id") REFERENCES "public"."staff"("id","unit_id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "cover_rooms" ADD CONSTRAINT "cover_rooms_cover_id_cover_periods_id_fk" FOREIGN KEY ("cover_id") REFERENCES "public"."cover_periods"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "cover_rooms" ADD CONSTRAINT "cover_rooms_unit_id_room_rooms_unit_id_number_fk" FOREIGN KEY ("unit_id","room") REFERENCES "public"."rooms"("unit_id","number") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "idempotency_keys" ADD CONSTRAINT "idempotency_keys_actor_id_staff_id_fk" FOREIGN KEY ("actor_id") REFERENCES "public"."staff"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "regular_assignments" ADD CONSTRAINT "regular_assignments_staff_id_unit_id_staff_id_unit_id_fk" FOREIGN KEY ("staff_id","unit_id") REFERENCES "public"."staff"("id","unit_id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "regular_assignments" ADD CONSTRAINT "regular_assignments_unit_id_room_rooms_unit_id_number_fk" FOREIGN KEY ("unit_id","room") REFERENCES "public"."rooms"("unit_id","number") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "rooms" ADD CONSTRAINT "rooms_unit_id_units_id_fk" FOREIGN KEY ("unit_id") REFERENCES "public"."units"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "sessions" ADD CONSTRAINT "sessions_staff_id_staff_id_fk" FOREIGN KEY ("staff_id") REFERENCES "public"."staff"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "staff" ADD CONSTRAINT "staff_unit_id_units_id_fk" FOREIGN KEY ("unit_id") REFERENCES "public"."units"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
CREATE UNIQUE INDEX "audit_one_transition_per_cover" ON "audit_events" USING btree ("cover_id","event") WHERE "audit_events"."cover_id" is not null;--> statement-breakpoint
CREATE INDEX "audit_unit_created_idx" ON "audit_events" USING btree ("unit_id","created_at");--> statement-breakpoint
CREATE UNIQUE INDEX "cover_one_open_per_requester" ON "cover_periods" USING btree ("requester_id") WHERE "cover_periods"."status" in ('requested', 'active', 'return_pending');--> statement-breakpoint
CREATE INDEX "cover_coverer_status_idx" ON "cover_periods" USING btree ("coverer_id","status");--> statement-breakpoint
CREATE INDEX "cover_unit_idx" ON "cover_periods" USING btree ("unit_id");--> statement-breakpoint
CREATE INDEX "sessions_staff_idx" ON "sessions" USING btree ("staff_id");