declare module '*.module.css' {
  const classes: Record<string, string>
  export default classes
}

declare module '*.css' {
  const classes: Record<string, string>
  export default classes
}

declare const __PORTAL_CLOUD_API_ORIGIN__: string
declare const __PORTAL_LICENSE_PUBLIC_KEY_JWK__: string
declare const __PORTAL_TAVERN_WEB_URL__: string
