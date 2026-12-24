import type { MetadataRoute } from 'next';
import { siteUrl } from './site';

export default function robots(): MetadataRoute.Robots {
  return {
    // Account and staff pages carry their own noindex tag, which crawlers can
    // only obey if they are allowed to read the page.
    rules: { userAgent: '*', allow: '/' },
    sitemap: siteUrl + '/sitemap.xml',
  };
}
