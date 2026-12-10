import type { UnsplashPhoto } from '@/types'
import apiClient from './axios'

export const searchPhotos = (query: string, page = 1) =>
  apiClient.get<{
    results: UnsplashPhoto[]
    total: number
    total_pages: number
  }>('/api/unsplash/search', { params: { query, page } })

export const getPhotoById = (id: string) =>
  apiClient.get<UnsplashPhoto>(`/api/unsplash/photos/${id}`)

// 後端觸發 Unsplash 下載追蹤後，回傳帶 `dl` 參數的 CDN 網址，由瀏覽器直接下載原圖
export const getPhotoDownloadUrl = (id: string) =>
  apiClient.get<{ url: string }>(`/api/unsplash/photos/${id}/download`)
