# SED Mini Frontend

Интерфейс проектов на React, TypeScript и Vite. Для запуска нужен Node.js 24.12 или новее и работающий [API](../backend/README.md).

Из корня проекта:

```bash
cp frontend/.env.example frontend/.env.local
npm --prefix frontend ci
npm --prefix frontend run dev
```

Если API запущен на другом порту, укажи его адрес в `API_TARGET` в `frontend/.env.local`. Открой [http://localhost:5173](http://localhost:5173). В браузере запросы идут на тот же адрес через префикс `/api`, который Vite убирает при проксировании в Express. Если порт фронтенда занят, добавь к команде запуска `-- --port 5174`.

В интерфейсе доступны регистрация, вход, выход и восстановление сеанса после перезагрузки вкладки. Сеанс хранится в `sessionStorage`. После входа можно создать проект и стать его владельцем. Владелец может просматривать, редактировать и удалять свой проект. Участник может просматривать проекты, к которым ему выдали доступ.

```bash
npm --prefix frontend run build
npm --prefix frontend run preview
```

Для публикации обслуживай каталог `frontend/dist` и проксируй `/api/*` в Express без префикса `/api`.
