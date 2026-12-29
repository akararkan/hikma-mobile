/* The variant picker moved to src/shared/lib/imageVariants.ts so shared UI (Avatar) can use it
   too (shared must not import features — architecture rule R1). Re-exported here so every
   existing feature import keeps working unchanged. */
export * from '@/shared/lib/imageVariants'
