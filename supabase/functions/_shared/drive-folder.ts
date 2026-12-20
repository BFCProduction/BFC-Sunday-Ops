/** Pull a Google Drive folder ID out of a pasted link, or accept a bare ID. */
export function driveFolderIdFromInput(input: unknown): string | null {
  const value = typeof input === 'string' ? input.trim() : ''
  if (!value) return null
  const fromUrl = value.match(/\/folders\/([A-Za-z0-9_-]{10,})/) ?? value.match(/[?&]id=([A-Za-z0-9_-]{10,})/)
  if (fromUrl) return fromUrl[1]
  return /^[A-Za-z0-9_-]{10,}$/.test(value) ? value : null
}
