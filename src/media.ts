export interface MediaSettings {
  thumbnailWidth: number
  mobileWidth: number
  desktopWidth: number
  webpQuality: number
}

export const defaultMediaSettings: Readonly<MediaSettings> = {
  thumbnailWidth: 320,
  mobileWidth: 600,
  desktopWidth: 1200,
  webpQuality: 82
}

export const svgFilename = 'vector.svg'
