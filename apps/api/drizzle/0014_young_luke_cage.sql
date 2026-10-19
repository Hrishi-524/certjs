ALTER TABLE "jobs" ALTER COLUMN "job_type" SET DATA TYPE "public"."job_type";--> statement-breakpoint
ALTER TABLE "jobs" ALTER COLUMN "status" SET DEFAULT 'pending'::"public"."job_status";--> statement-breakpoint
ALTER TABLE "jobs" ALTER COLUMN "status" SET DATA TYPE "public"."job_status" USING "status"::"public"."job_status";--> statement-breakpoint
ALTER TABLE "placeholders" ALTER COLUMN "strategy" SET DATA TYPE "public"."placeholder_startergy";--> statement-breakpoint
ALTER TABLE "placeholders" ALTER COLUMN "strategy" SET DEFAULT 'shrink';--> statement-breakpoint
ALTER TABLE "placeholders" ALTER COLUMN "align" SET DATA TYPE "public"."placeholder_align";--> statement-breakpoint
ALTER TABLE "placeholders" ALTER COLUMN "align" SET DEFAULT 'left';