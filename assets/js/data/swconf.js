---
layout: null
permalink: /assets/js/data/swconf.js
sitemap: false
---
// Retain Chirpy's cache contract and add the three static study views.
// No note IDs, drafts, PDFs or API responses belong in the install list.
const swconf = {
  {% if site.pwa.cache.enabled %}
  cacheName: 'chirpy-{{ site.time | date: "%s" }}',
  resources: [
    '{{ "/assets/css/:THEME.css" | replace: ":THEME", site.theme | relative_url }}',
    '{{ "/" | relative_url }}',
    {% for tab in site.tabs %}'{{ tab.url | relative_url }}',{% endfor %}
    {% assign cached = site.static_files | where: 'swcache', true %}
    {% for file in cached %}'{{ file.path | relative_url }}',{% endfor %}
    '{{ "/career/window/" | relative_url }}',
    '{{ "/career/window/literature/" | relative_url }}',
    '{{ "/career/window/journal/" | relative_url }}',
    '{{ "/career-window.webmanifest" | relative_url }}',
    '{{ "/assets/img/plan-window.svg" | relative_url }}',
    {% for asset in site.data.study_assets.styles %}
      '{{ "/assets/css/" | append: asset.file | append: ".css" | relative_url }}?v={{ asset.version }}',
    {% endfor %}
    {% for asset in site.data.study_assets.scripts %}
      '{{ "/assets/js/" | append: asset.file | append: ".js" | relative_url }}?v={{ asset.version }}',
    {% endfor %}
  ],
  interceptor: {
    paths: [
      {% for path in site.pwa.cache.deny_paths %}
        {% unless path == empty %}'{{ path | relative_url }}',{% endunless %}
      {% endfor %}
    ],
    urlPrefixes: [
      'https://api.crossref.org/',
      {% if site.analytics.goatcounter.id != nil and site.pageviews.provider == 'goatcounter' %}
        'https://{{ site.analytics.goatcounter.id }}.goatcounter.com/counter/',
      {% endif %}
    ]
  },
  purge: false
  {% else %}
  purge: true
  {% endif %}
};
