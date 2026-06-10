FROM nginx:alpine

# Copiar el frontend
COPY index.html /usr/share/nginx/html/index.html

# Configuración de nginx para proxy reverso a la API
COPY nginx.conf /etc/nginx/conf.d/default.conf

EXPOSE 80
