CREATE TABLE "generation_quotas" (
    "user_id" text PRIMARY KEY NOT NULL,
    "minute_start" timestamp with time zone NOT NULL,
    "minute_count" integer NOT NULL,
    "day_start" timestamp with time zone NOT NULL,
    "day_count" integer NOT NULL,
    "month_start" timestamp with time zone NOT NULL,
    "month_count" integer NOT NULL,
    CONSTRAINT "generation_quotas_user_id_user_id_fk"
        FOREIGN KEY ("user_id") REFERENCES "public"."user"("id") ON DELETE CASCADE
);
