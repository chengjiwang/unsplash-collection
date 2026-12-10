-- CreateIndex
CREATE INDEX "collection_images_collection_id_added_at_idx" ON "collection_images"("collection_id", "added_at" DESC);

-- CreateIndex
CREATE INDEX "collections_user_id_created_at_idx" ON "collections"("user_id", "created_at" DESC);
