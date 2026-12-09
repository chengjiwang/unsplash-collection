import type {
  Collection,
  CollectionImage,
} from '../../generated/prisma/client.js';

// API 回應一律用 snake_case；前端 src/types 的型別與這裡對應，欄位改名時兩邊要一起改

export const toCollectionDto = (c: Collection) => ({
  id: c.id,
  name: c.name,
  created_at: c.createdAt,
});

export const toPreviewImageDto = (
  img: Pick<CollectionImage, 'thumbUrl' | 'smallUrl'>
) => ({
  thumb_url: img.thumbUrl,
  small_url: img.smallUrl,
});

export const toImageDto = (img: CollectionImage) => ({
  id: img.id,
  image_id: img.imageId,
  image_url: img.imageUrl,
  thumb_url: img.thumbUrl,
  small_url: img.smallUrl,
  author_name: img.authorName,
  published_at: img.publishedAt,
  added_at: img.addedAt,
});

// POST /api/collections/:id/images 只回傳新增結果的摘要
export const toAddedImageDto = (img: CollectionImage) => ({
  id: img.id,
  collection_id: img.collectionId,
  image_id: img.imageId,
  added_at: img.addedAt,
});
