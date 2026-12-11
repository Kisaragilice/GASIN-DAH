FROM nginx:1.27-alpine

COPY nginx.conf /etc/nginx/conf.d/default.conf
COPY index.html styles.css utils.js animations.js config.js api.js app.js favicon.svg /usr/share/nginx/html/
COPY vendor /usr/share/nginx/html/vendor

EXPOSE 80
HEALTHCHECK --interval=30s --timeout=3s --start-period=5s --retries=3 \
  CMD wget -q -O /dev/null http://127.0.0.1/ || exit 1
