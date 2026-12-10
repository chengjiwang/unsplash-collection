<script setup lang="ts">
import { getPhotoDownloadUrl } from '@/api/unsplash'
import type { UnsplashPhoto } from '@/types'
import { Button } from '@/components/ui/button'
import { Download, Plus } from '@lucide/vue'
import { computed, ref } from 'vue'
import { toast } from 'vue-sonner'
import { getApiErrorMessage } from '@/lib/apiError'

const props = defineProps<{
  photo: UnsplashPhoto
}>()

const emit = defineEmits<{
  addToCollection: []
}>()

const isDownloading = ref(false)

const formattedDate = computed(() => {
  return new Date(props.photo.created_at).toLocaleDateString('en-US', {
    year: 'numeric',
    month: 'long',
    day: 'numeric',
  })
})

async function handleDownload() {
  if (isDownloading.value) return
  isDownloading.value = true
  try {
    const { data } = await getPhotoDownloadUrl(props.photo.id)
    // CDN 回 Content-Disposition: attachment，瀏覽器只會開始下載、不會離開頁面。
    // 跨來源的 <a download> 檔名會被忽略，檔名由後端加的 `dl` 參數決定。
    window.location.assign(data.url)
  } catch (err) {
    toast.error(getApiErrorMessage(err, 'Failed to download photo'))
  } finally {
    isDownloading.value = false
  }
}
</script>

<template>
  <div class="flex flex-col gap-4">
    <!-- Author -->
    <div class="flex items-center gap-3">
      <img
        v-if="photo.user.profile_image?.small"
        :src="photo.user.profile_image.small"
        :alt="photo.user.name"
        class="h-10 w-10 rounded-full object-cover"
      />
      <div
        v-else
        class="flex h-10 w-10 items-center justify-center rounded-full bg-brand-border text-sm font-semibold text-brand-ink"
      >
        {{ photo.user.name.charAt(0).toUpperCase() }}
      </div>
      <span class="text-sm font-semibold text-brand-ink">{{ photo.user.name }}</span>
    </div>

    <!-- Published date -->
    <p class="text-sm text-brand-muted">Published on {{ formattedDate }}</p>

    <!-- Action buttons -->
    <div class="flex items-center gap-3">
      <Button
        variant="secondary"
        class="flex items-center gap-2 rounded-sm px-4 py-2 text-sm font-medium text-brand-ink transition-colors bg-brand-border hover:bg-brand-hover"
        @click="emit('addToCollection')"
      >
        <Plus class="h-4 w-4" />
        Add to Collection
      </Button>

      <Button
        variant="secondary"
        class="flex items-center gap-2 rounded-sm px-4 py-2 text-sm font-medium text-brand-ink transition-colors bg-brand-border hover:bg-brand-hover disabled:opacity-50 disabled:cursor-not-allowed"
        :disabled="isDownloading"
        @click="handleDownload"
      >
        <Download class="h-4 w-4" />
        {{ isDownloading ? 'Downloading...' : 'Download' }}
      </Button>
    </div>
  </div>
</template>
