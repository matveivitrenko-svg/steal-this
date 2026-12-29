# Аудит качества фотографий товаров

Сформирован: 2026-12-29T14:16:08.945Z

> Инвентаризация текущего рабочего каталога в режиме только чтения. Локальная SQLite-БД и `data/uploads/` — игнорируемые приватные runtime-данные; отчёт их не меняет и не переписывает tracked snapshot.

## Итоги

- Локальная БД: 12 товаров, 120 полных фото, 240 файлов (полные версии и карточки).
- Tracked `seed-snapshot/`: 12 товаров, 124 полных фото, 248 файлов (полные версии и карточки).
- Битые или нечитаемые ссылки: БД 0, snapshot 0. Лишние файлы без ссылок: БД 0, snapshot 0.
- Точные дубликаты файлов (SHA-256): БД 0 групп, snapshot 0 групп.
- Расхождения между БД и snapshot: 1.
- Отсутствующие/лишние папки демо-сидов: 0/0.
- Низкое разрешение (длинная сторона < 1000px): 83 фото в локальной БД, 87 в tracked snapshot.
- Кандидаты по эвристике низкого размера файла: локально 6, snapshot 6. Это только ориентир для проверки, не оценка качества изображения.
- Шесть кандидатов с низким числом байт на пиксель — в основном однотонная одежда на ровном фоне; на контактном листе явных блочных артефактов при обычном размере просмотра не видно. Это не исключает сжатие исходников при увеличении 100%.
- Все связанные полные фото и карточки декодируются как WebP. Пропорции вариантов совпадают; у некоторых маленьких исходников полный и карточный варианты имеют одинаковый размер, поскольку сервер не увеличивает файлы.
- Пиксельно идентичных дубликатов нет. Почти одинаковые кадры автоматически не объединялись: похожие фотографии могут показывать разные ракурсы товара.
- Шаблоны получают пути `/uploads/<filename>` и `cardUrl` через API. Полные WebP и варианты для карточек уже есть; дополнительный `srcset` не требуется.
- Использование в шаблонах: `ProductCard.tsx` и `SearchOverlay.tsx` показывают `mainImage` (карточный вариант); `ProductModal.tsx` и `ProductLightbox.tsx` используют полный `url` в галерее и карточные URL для миниатюр/фона.

## Фото, которым нужен внешний апскейл или замена исходника

У следующих фото из локального каталога длинная сторона меньше 1000 px. AI-апскейл может сделать их аккуратнее при большом отображении, но не восстановит точные детали, которых нет в исходнике. Если возможно, предпочтительнее найти оригиналы в большем разрешении. Полный список файлов также есть в JSON.

- **Louis Vuitton Damier Beanie** (5): `c18667ed-0ecd-48aa-ab58-2f9f6a39f2c6.webp (655×610)`, `4916090b-6f29-450a-ba79-b32682b90cee.webp (555×623)`, `d3d34060-31ed-41c1-a9a1-28c8001d07fc.webp (539×628)`, `4cea4552-ac8f-40fc-b963-a8c606f69549.webp (588×634)`, `b9578682-3255-49bd-b758-baf101de15c4.webp (563×631)`
- **Nike Air Max Plus Tn Triple Black** (9): `fdc8ec4d-37fc-4e38-b9b0-304be1e0ec13.webp (640×427)`, `b32873a2-0853-4cf3-889e-951163e7ee01.webp (640×427)`, `6a8536e1-042e-43b4-82a9-1b5959ea0480.webp (640×427)`, `ac57cc3c-a353-4b6e-b248-c560f578f814.webp (640×427)`, `86b9f8f9-6dd9-4287-9040-77c2231c022f.webp (640×427)`, `c2c3e4df-5e12-4260-baad-579ba6b15d05.webp (640×427)`, `aa2db787-4ed7-4ed8-8192-f1b3d2816d59.webp (640×427)`, `27d8404b-b3b3-413b-a925-7a74160ced54.webp (640×427)`, `37346221-1660-4498-8404-bbe0590d7f7b.webp (640×427)`
- **Nike Tech Fleese** (8): `c3976335-02e9-409c-8ec6-7327d59a8fee.webp (400×400)`, `6f23cfd9-416b-4c58-a5e8-6dbc1b5a5d99.webp (400×401)`, `c921c2ac-5ea4-476c-bb58-9ffb4eaea150.webp (400×401)`, `db4099c6-1d71-417b-aa20-c6e1fd1b0756.webp (400×400)`, `0c06f8e2-8a8d-4827-8171-47dad3a1c1b7.webp (400×400)`, `d920e5ae-d02e-43a5-b523-1d30112056c9.webp (400×400)`, `9ecdb37e-dc7e-4c50-b843-c76d7037a87f.webp (400×400)`, `606d2071-952c-4a3e-bdb6-03f92595a648.webp (400×480)`
- **Goyard Saint-Sulpice** (10): `bf067a39-628f-463b-a909-c85e305dee49.webp (400×400)`, `4b485f03-2667-4651-920c-2ef964069e27.webp (400×400)`, `6b2d1908-c744-44b7-89e2-aee342e4b53d.webp (400×400)`, `fed7aa49-de05-4492-b245-35c03357816f.webp (400×400)`, `2ca37e64-bdfa-4469-ae2b-1fd018ce2c14.webp (400×400)`, `eb0d5a60-f63b-45ca-ade2-f4105f8052cc.webp (400×400)`, `cf0d9d23-9f26-4694-940d-e4c9d79c2e3f.webp (400×400)`, `6fd62e36-8cd9-4b8c-9599-fdefc70795d7.webp (800×800)`, `3873ea0d-cdbb-462f-aa98-7b0ed3a6bc6c.webp (400×400)`, `32052188-f2d7-4b4f-ba65-c8ea56b37575.webp (400×400)`
- **Adidas Campus 00s** (8): `48d0df39-2721-43d2-a38b-b4f3a7096310.webp (640×427)`, `bc3042bc-7731-4106-b11a-c8d1eb20d5ba.webp (640×427)`, `3a6f0494-f29e-43af-8e71-8f60cfc2b51f.webp (640×427)`, `26747dd6-899f-4fb7-99db-fd1aa9375525.webp (640×427)`, `dd23524e-ccb2-49eb-a779-5e600fcb8dae.webp (640×427)`, `580b8125-5f98-4f6e-942a-0856531bf320.webp (640×427)`, `cf8b17c5-ce92-4e5a-bdce-70ae921f8741.webp (640×427)`, `e8a68c13-14d7-43c8-ba60-ae4df688dc7e.webp (640×427)`
- **Denim Tears hoodie** (5): `e491773d-68c0-4d78-a53a-437450883c28.webp (400×400)`, `2ba8353e-c6df-4fbe-94f5-b19e11e80ee1.webp (400×400)`, `93058e30-3016-460d-a84a-13cb90f69bea.webp (400×400)`, `a378e362-4907-42ca-9651-265e12ed294d.webp (400×400)`, `8084267f-238c-449b-8b8f-cea0731b6b2e.webp (400×400)`
- **Nike Shox TL Triple Black** (11): `6a0f6d94-c623-4047-a891-fabb1b698607.webp (640×427)`, `c21eb39a-44f4-4e03-84ad-251b6512c48b.webp (491×321)`, `0b6d46ec-94e1-4509-b015-e191bfcb72a6.webp (531×307)`, `ef047d3f-b31a-4c3c-b7e0-836553d8d092.webp (472×293)`, `583bdad0-f795-496e-96c7-f23ed5563e47.webp (491×324)`, `b7876694-4163-488a-853c-934647ed88dc.webp (640×853)`, `2b4cefe5-e835-40e8-b976-0af9512a6817.webp (640×427)`, `3012116b-c8e0-4f52-8db9-19bc78bea137.webp (640×427)`, `538fa49c-ea85-4e79-8682-a932badf4b5b.webp (640×427)`, `5f40ceef-376f-4872-a7a3-50f3c45f1d40.webp (640×427)`, `cf5d1512-19c2-4086-81dc-c9dcebedf120.webp (640×427)`
- **Nike Air Max 95** (11): `d90753fe-bde7-4590-9a2f-920bf30e10a9.webp (640×427)`, `85a6f63e-badb-494e-a3c0-7b0d58896c1c.webp (640×427)`, `cfdfabe1-d790-4014-b08e-394aacdfc40b.webp (640×427)`, `977861b3-ab60-47f2-89f7-6eafbd854ed6.webp (640×427)`, `4adc9535-e492-4b9c-a60c-e33b290c11cf.webp (640×427)`, `b6d26d22-167f-4fee-81cf-afbfaa847773.webp (640×427)`, `54b50e11-fa37-42c8-bc6d-97e613bfd2b2.webp (640×427)`, `cdfbef64-529b-4475-83a2-210761da5e3b.webp (640×427)`, `a2fec25d-a9cf-4878-b120-1bf3ee4b7095.webp (640×427)`, `4363c92b-7b79-40aa-8799-079034e95e07.webp (640×427)`, `d28fe300-5ed0-4d7d-84a5-9f5cacf22096.webp (640×427)`
- **Ralph Lauren Polo Ing** (7): `058585b8-870e-4e77-9c81-4e09003edeb6.webp (800×800)`, `de0bcd67-1817-44d6-9456-16f917a16ba7.webp (800×800)`, `4ebe6bcf-a5b7-4e81-a1e1-7526b66cf887.webp (800×800)`, `aae9e2b4-de44-4d10-86ad-e689ab6f2e78.webp (800×800)`, `aae43b19-a6f3-45ed-b58e-9b0567812c3c.webp (800×800)`, `3077f70e-6e6d-4ac9-a060-fe312bbc4b1d.webp (800×800)`, `3a0b7c64-b951-4398-a0af-e7a962d907bd.webp (800×800)`
- **Moncler Logo Swearshirt** (9): `f1dd9737-5855-4386-b96e-819675a06a6f.webp (800×800)`, `2f1b4452-7630-4c45-984c-db7c67f16556.webp (800×800)`, `e8e8edbf-d271-40b4-b578-ad93252125b7.webp (800×800)`, `0b9b25a9-3652-4c09-8ff0-2edba6a90b26.webp (800×800)`, `2600b8c7-17a4-4457-adce-75ea8d3d2be6.webp (800×800)`, `60d1f80b-2547-4722-a06e-265f40f3d7d9.webp (800×800)`, `e683e117-55f2-4288-a4c2-eb78e271750d.webp (800×800)`, `8a0a73c9-18f8-4129-9df4-3c0035dbc0d3.webp (800×800)`, `22fded8d-56fe-4676-ab60-584e8d147a1c.webp (800×600)`

## Локальная БД — все товары и файлы фотографий

### Nike Air Force 1 '07 White (`nike-air-force-1-07-white`) — 9 фото

- 1 (главное): `f307b66f-94cf-4a18-9a04-9e8930f9fe0b.webp` — 1600x2000; карточка `f307b66f-94cf-4a18-9a04-9e8930f9fe0b-card.webp` — 800x1000
- 2: `685f6005-b4d3-4259-8339-1815e7dbac8b.webp` — 1600x2000; карточка `685f6005-b4d3-4259-8339-1815e7dbac8b-card.webp` — 800x1000
- 3: `16191e21-b6f2-4b64-8d6d-2ebd49a8c16d.webp` — 1600x2000; карточка `16191e21-b6f2-4b64-8d6d-2ebd49a8c16d-card.webp` — 800x1000
- 4: `d097ff63-9f72-4e95-a892-28e8931d92ae.webp` — 1600x2000; карточка `d097ff63-9f72-4e95-a892-28e8931d92ae-card.webp` — 800x1000
- 5: `48f49cee-0724-4170-b418-16ac43e823f9.webp` — 1600x2000; карточка `48f49cee-0724-4170-b418-16ac43e823f9-card.webp` — 800x1000
- 6: `43e7db53-efd8-47bb-abd8-d9ebf297fc80.webp` — 1600x2000; карточка `43e7db53-efd8-47bb-abd8-d9ebf297fc80-card.webp` — 800x1000
- 7: `7381e7fd-e5ae-4568-abbd-47f0dd61fa0e.webp` — 1600x2000; карточка `7381e7fd-e5ae-4568-abbd-47f0dd61fa0e-card.webp` — 800x1000
- 8: `47fb7897-d641-4581-ac45-c1fe1e110e6c.webp` — 1600x2000; карточка `47fb7897-d641-4581-ac45-c1fe1e110e6c-card.webp` — 800x1000
- 9: `150f3f58-ebeb-433b-a9ae-5e685a2b8859.webp` — 1600x2000; карточка `150f3f58-ebeb-433b-a9ae-5e685a2b8859-card.webp` — 800x1000

### Louis Vuitton Damier Beanie (`nike-air-max-1-university-red`) — 9 фото

- 1 (главное): `c18667ed-0ecd-48aa-ab58-2f9f6a39f2c6.webp` — 655x610; карточка `c18667ed-0ecd-48aa-ab58-2f9f6a39f2c6-card.webp` — 655x610
- 2: `0ddae800-205a-491d-b02e-fdfb009f93dc.webp` — 1000x1000; карточка `0ddae800-205a-491d-b02e-fdfb009f93dc-card.webp` — 800x800
- 3: `4916090b-6f29-450a-ba79-b32682b90cee.webp` — 555x623; карточка `4916090b-6f29-450a-ba79-b32682b90cee-card.webp` — 555x623
- 4: `d3d34060-31ed-41c1-a9a1-28c8001d07fc.webp` — 539x628; карточка `d3d34060-31ed-41c1-a9a1-28c8001d07fc-card.webp` — 539x628
- 5: `4cea4552-ac8f-40fc-b963-a8c606f69549.webp` — 588x634; карточка `4cea4552-ac8f-40fc-b963-a8c606f69549-card.webp` — 588x634
- 6: `b9578682-3255-49bd-b758-baf101de15c4.webp` — 563x631; карточка `b9578682-3255-49bd-b758-baf101de15c4-card.webp` — 563x631
- 7: `dd6d2a6e-d87e-49d7-ba65-f2e64fb16648.webp` — 1074x1074; карточка `dd6d2a6e-d87e-49d7-ba65-f2e64fb16648-card.webp` — 800x800
- 8: `d1f01009-c22d-4872-b455-582d1eace28d.webp` — 1440x1920; карточка `d1f01009-c22d-4872-b455-582d1eace28d-card.webp` — 750x1000
- 9: `6c1368ae-59ad-4e88-8d12-544bb0b4f05d.webp` — 1440x1920; карточка `6c1368ae-59ad-4e88-8d12-544bb0b4f05d-card.webp` — 750x1000

### Nike Air Max Plus Tn Triple Black (`nike-air-force-1-07-wheat`) — 9 фото

- 1: `fdc8ec4d-37fc-4e38-b9b0-304be1e0ec13.webp` — 640x427; карточка `fdc8ec4d-37fc-4e38-b9b0-304be1e0ec13-card.webp` — 640x427
- 2: `b32873a2-0853-4cf3-889e-951163e7ee01.webp` — 640x427; карточка `b32873a2-0853-4cf3-889e-951163e7ee01-card.webp` — 640x427
- 3: `6a8536e1-042e-43b4-82a9-1b5959ea0480.webp` — 640x427; карточка `6a8536e1-042e-43b4-82a9-1b5959ea0480-card.webp` — 640x427
- 4: `ac57cc3c-a353-4b6e-b248-c560f578f814.webp` — 640x427; карточка `ac57cc3c-a353-4b6e-b248-c560f578f814-card.webp` — 640x427
- 5: `86b9f8f9-6dd9-4287-9040-77c2231c022f.webp` — 640x427; карточка `86b9f8f9-6dd9-4287-9040-77c2231c022f-card.webp` — 640x427
- 6: `c2c3e4df-5e12-4260-baad-579ba6b15d05.webp` — 640x427; карточка `c2c3e4df-5e12-4260-baad-579ba6b15d05-card.webp` — 640x427
- 7: `aa2db787-4ed7-4ed8-8192-f1b3d2816d59.webp` — 640x427; карточка `aa2db787-4ed7-4ed8-8192-f1b3d2816d59-card.webp` — 640x427
- 8: `27d8404b-b3b3-413b-a925-7a74160ced54.webp` — 640x427; карточка `27d8404b-b3b3-413b-a925-7a74160ced54-card.webp` — 640x427
- 9 (главное): `37346221-1660-4498-8404-bbe0590d7f7b.webp` — 640x427; карточка `37346221-1660-4498-8404-bbe0590d7f7b-card.webp` — 640x427

### Nike Tech Fleese (`hudi-steal-this-essential`) — 8 фото

- 1: `c3976335-02e9-409c-8ec6-7327d59a8fee.webp` — 400x400; карточка `c3976335-02e9-409c-8ec6-7327d59a8fee-card.webp` — 400x400
- 2: `6f23cfd9-416b-4c58-a5e8-6dbc1b5a5d99.webp` — 400x401; карточка `6f23cfd9-416b-4c58-a5e8-6dbc1b5a5d99-card.webp` — 400x401
- 3: `c921c2ac-5ea4-476c-bb58-9ffb4eaea150.webp` — 400x401; карточка `c921c2ac-5ea4-476c-bb58-9ffb4eaea150-card.webp` — 400x401
- 4: `db4099c6-1d71-417b-aa20-c6e1fd1b0756.webp` — 400x400; карточка `db4099c6-1d71-417b-aa20-c6e1fd1b0756-card.webp` — 400x400
- 5: `0c06f8e2-8a8d-4827-8171-47dad3a1c1b7.webp` — 400x400; карточка `0c06f8e2-8a8d-4827-8171-47dad3a1c1b7-card.webp` — 400x400
- 6: `d920e5ae-d02e-43a5-b523-1d30112056c9.webp` — 400x400; карточка `d920e5ae-d02e-43a5-b523-1d30112056c9-card.webp` — 400x400
- 7: `9ecdb37e-dc7e-4c50-b843-c76d7037a87f.webp` — 400x400; карточка `9ecdb37e-dc7e-4c50-b843-c76d7037a87f-card.webp` — 400x400
- 8 (главное): `606d2071-952c-4a3e-bdb6-03f92595a648.webp` — 400x480; карточка `606d2071-952c-4a3e-bdb6-03f92595a648-card.webp` — 400x480

### Goyard Saint-Sulpice (`futbolka-steal-this-original`) — 12 фото

- 1 (главное): `fb542e18-5c2e-4f5d-85d6-3e4546255f5a.webp` — 1440x1598; карточка `fb542e18-5c2e-4f5d-85d6-3e4546255f5a-card.webp` — 800x888
- 2: `bf067a39-628f-463b-a909-c85e305dee49.webp` — 400x400; карточка `bf067a39-628f-463b-a909-c85e305dee49-card.webp` — 400x400
- 3: `4b485f03-2667-4651-920c-2ef964069e27.webp` — 400x400; карточка `4b485f03-2667-4651-920c-2ef964069e27-card.webp` — 400x400
- 4: `6b2d1908-c744-44b7-89e2-aee342e4b53d.webp` — 400x400; карточка `6b2d1908-c744-44b7-89e2-aee342e4b53d-card.webp` — 400x400
- 5: `fed7aa49-de05-4492-b245-35c03357816f.webp` — 400x400; карточка `fed7aa49-de05-4492-b245-35c03357816f-card.webp` — 400x400
- 6: `2ca37e64-bdfa-4469-ae2b-1fd018ce2c14.webp` — 400x400; карточка `2ca37e64-bdfa-4469-ae2b-1fd018ce2c14-card.webp` — 400x400
- 7: `eb0d5a60-f63b-45ca-ade2-f4105f8052cc.webp` — 400x400; карточка `eb0d5a60-f63b-45ca-ade2-f4105f8052cc-card.webp` — 400x400
- 8: `cf0d9d23-9f26-4694-940d-e4c9d79c2e3f.webp` — 400x400; карточка `cf0d9d23-9f26-4694-940d-e4c9d79c2e3f-card.webp` — 400x400
- 9: `6fd62e36-8cd9-4b8c-9599-fdefc70795d7.webp` — 800x800; карточка `6fd62e36-8cd9-4b8c-9599-fdefc70795d7-card.webp` — 800x800
- 10: `fdc0b23d-a6ca-455d-b3b4-a0317f02d97c.webp` — 1600x1600; карточка `fdc0b23d-a6ca-455d-b3b4-a0317f02d97c-card.webp` — 800x800
- 11: `3873ea0d-cdbb-462f-aa98-7b0ed3a6bc6c.webp` — 400x400; карточка `3873ea0d-cdbb-462f-aa98-7b0ed3a6bc6c-card.webp` — 400x400
- 12: `32052188-f2d7-4b4f-ba65-c8ea56b37575.webp` — 400x400; карточка `32052188-f2d7-4b4f-ba65-c8ea56b37575-card.webp` — 400x400

### Adidas Campus 00s (`ryukzak-padded-navy`) — 8 фото

- 1 (главное): `48d0df39-2721-43d2-a38b-b4f3a7096310.webp` — 640x427; карточка `48d0df39-2721-43d2-a38b-b4f3a7096310-card.webp` — 640x427
- 2: `bc3042bc-7731-4106-b11a-c8d1eb20d5ba.webp` — 640x427; карточка `bc3042bc-7731-4106-b11a-c8d1eb20d5ba-card.webp` — 640x427
- 3: `3a6f0494-f29e-43af-8e71-8f60cfc2b51f.webp` — 640x427; карточка `3a6f0494-f29e-43af-8e71-8f60cfc2b51f-card.webp` — 640x427
- 4: `26747dd6-899f-4fb7-99db-fd1aa9375525.webp` — 640x427; карточка `26747dd6-899f-4fb7-99db-fd1aa9375525-card.webp` — 640x427
- 5: `dd23524e-ccb2-49eb-a779-5e600fcb8dae.webp` — 640x427; карточка `dd23524e-ccb2-49eb-a779-5e600fcb8dae-card.webp` — 640x427
- 6: `580b8125-5f98-4f6e-942a-0856531bf320.webp` — 640x427; карточка `580b8125-5f98-4f6e-942a-0856531bf320-card.webp` — 640x427
- 7: `cf8b17c5-ce92-4e5a-bdce-70ae921f8741.webp` — 640x427; карточка `cf8b17c5-ce92-4e5a-bdce-70ae921f8741-card.webp` — 640x427
- 8: `e8a68c13-14d7-43c8-ba60-ae4df688dc7e.webp` — 640x427; карточка `e8a68c13-14d7-43c8-ba60-ae4df688dc7e-card.webp` — 640x427

### Denim Tears hoodie (`kepka-classic-white`) — 12 фото

- 1 (главное): `b591a96a-08bd-4064-b681-d67fd5ab798e.webp` — 1280x1280; карточка `b591a96a-08bd-4064-b681-d67fd5ab798e-card.webp` — 800x800
- 2: `4939f8a5-3ea2-45e6-9e02-dbbcaebb01fe.webp` — 1280x1280; карточка `4939f8a5-3ea2-45e6-9e02-dbbcaebb01fe-card.webp` — 800x800
- 3: `25f2897a-e7e9-4619-b821-3f9fc39c06df.webp` — 1280x1280; карточка `25f2897a-e7e9-4619-b821-3f9fc39c06df-card.webp` — 800x800
- 4: `30a2e5b2-9696-4258-9c80-a80c9fe21e23.webp` — 1280x1280; карточка `30a2e5b2-9696-4258-9c80-a80c9fe21e23-card.webp` — 800x800
- 5: `e491773d-68c0-4d78-a53a-437450883c28.webp` — 400x400; карточка `e491773d-68c0-4d78-a53a-437450883c28-card.webp` — 400x400
- 6: `2ba8353e-c6df-4fbe-94f5-b19e11e80ee1.webp` — 400x400; карточка `2ba8353e-c6df-4fbe-94f5-b19e11e80ee1-card.webp` — 400x400
- 7: `79e8c86a-864b-4d08-81c7-ca2b1c7dbea6.webp` — 1280x1280; карточка `79e8c86a-864b-4d08-81c7-ca2b1c7dbea6-card.webp` — 800x800
- 8: `444594b4-39e1-40e4-a9b9-2b6dfe1e6594.webp` — 1280x1280; карточка `444594b4-39e1-40e4-a9b9-2b6dfe1e6594-card.webp` — 800x800
- 9: `93058e30-3016-460d-a84a-13cb90f69bea.webp` — 400x400; карточка `93058e30-3016-460d-a84a-13cb90f69bea-card.webp` — 400x400
- 10: `b61e3473-fc93-4041-a5c0-31a9d3f8b677.webp` — 1280x1280; карточка `b61e3473-fc93-4041-a5c0-31a9d3f8b677-card.webp` — 800x800
- 11: `a378e362-4907-42ca-9651-265e12ed294d.webp` — 400x400; карточка `a378e362-4907-42ca-9651-265e12ed294d-card.webp` — 400x400
- 12: `8084267f-238c-449b-8b8f-cea0731b6b2e.webp` — 400x400; карточка `8084267f-238c-449b-8b8f-cea0731b6b2e-card.webp` — 400x400

### Nike Shox TL Triple Black (`karhu-fusion-2-0`) — 12 фото

- 1 (главное): `6a0f6d94-c623-4047-a891-fabb1b698607.webp` — 640x427; карточка `6a0f6d94-c623-4047-a891-fabb1b698607-card.webp` — 640x427
- 2: `c21eb39a-44f4-4e03-84ad-251b6512c48b.webp` — 491x321; карточка `c21eb39a-44f4-4e03-84ad-251b6512c48b-card.webp` — 491x321
- 3: `0b6d46ec-94e1-4509-b015-e191bfcb72a6.webp` — 531x307; карточка `0b6d46ec-94e1-4509-b015-e191bfcb72a6-card.webp` — 531x307
- 4: `ef047d3f-b31a-4c3c-b7e0-836553d8d092.webp` — 472x293; карточка `ef047d3f-b31a-4c3c-b7e0-836553d8d092-card.webp` — 472x293
- 5: `583bdad0-f795-496e-96c7-f23ed5563e47.webp` — 491x324; карточка `583bdad0-f795-496e-96c7-f23ed5563e47-card.webp` — 491x324
- 6: `b7876694-4163-488a-853c-934647ed88dc.webp` — 640x853; карточка `b7876694-4163-488a-853c-934647ed88dc-card.webp` — 640x853
- 7: `2b4cefe5-e835-40e8-b976-0af9512a6817.webp` — 640x427; карточка `2b4cefe5-e835-40e8-b976-0af9512a6817-card.webp` — 640x427
- 8: `3012116b-c8e0-4f52-8db9-19bc78bea137.webp` — 640x427; карточка `3012116b-c8e0-4f52-8db9-19bc78bea137-card.webp` — 640x427
- 9: `538fa49c-ea85-4e79-8682-a932badf4b5b.webp` — 640x427; карточка `538fa49c-ea85-4e79-8682-a932badf4b5b-card.webp` — 640x427
- 10: `5f40ceef-376f-4872-a7a3-50f3c45f1d40.webp` — 640x427; карточка `5f40ceef-376f-4872-a7a3-50f3c45f1d40-card.webp` — 640x427
- 11: `cf5d1512-19c2-4086-81dc-c9dcebedf120.webp` — 640x427; карточка `cf5d1512-19c2-4086-81dc-c9dcebedf120-card.webp` — 640x427
- 12: `60001d84-4672-485a-b9b9-57eb4872e21e.webp` — 1080x720; карточка `60001d84-4672-485a-b9b9-57eb4872e21e-card.webp` — 800x533

### Nike Air Max 95 (`vans-old-skool-burgundy`) — 12 фото

- 1 (главное): `d90753fe-bde7-4590-9a2f-920bf30e10a9.webp` — 640x427; карточка `d90753fe-bde7-4590-9a2f-920bf30e10a9-card.webp` — 640x427
- 2: `85a6f63e-badb-494e-a3c0-7b0d58896c1c.webp` — 640x427; карточка `85a6f63e-badb-494e-a3c0-7b0d58896c1c-card.webp` — 640x427
- 3: `cfdfabe1-d790-4014-b08e-394aacdfc40b.webp` — 640x427; карточка `cfdfabe1-d790-4014-b08e-394aacdfc40b-card.webp` — 640x427
- 4: `977861b3-ab60-47f2-89f7-6eafbd854ed6.webp` — 640x427; карточка `977861b3-ab60-47f2-89f7-6eafbd854ed6-card.webp` — 640x427
- 5: `4adc9535-e492-4b9c-a60c-e33b290c11cf.webp` — 640x427; карточка `4adc9535-e492-4b9c-a60c-e33b290c11cf-card.webp` — 640x427
- 6: `b6d26d22-167f-4fee-81cf-afbfaa847773.webp` — 640x427; карточка `b6d26d22-167f-4fee-81cf-afbfaa847773-card.webp` — 640x427
- 7: `54b50e11-fa37-42c8-bc6d-97e613bfd2b2.webp` — 640x427; карточка `54b50e11-fa37-42c8-bc6d-97e613bfd2b2-card.webp` — 640x427
- 8: `cdfbef64-529b-4475-83a2-210761da5e3b.webp` — 640x427; карточка `cdfbef64-529b-4475-83a2-210761da5e3b-card.webp` — 640x427
- 9: `a2fec25d-a9cf-4878-b120-1bf3ee4b7095.webp` — 640x427; карточка `a2fec25d-a9cf-4878-b120-1bf3ee4b7095-card.webp` — 640x427
- 10: `4363c92b-7b79-40aa-8799-079034e95e07.webp` — 640x427; карточка `4363c92b-7b79-40aa-8799-079034e95e07-card.webp` — 640x427
- 11: `d28fe300-5ed0-4d7d-84a5-9f5cacf22096.webp` — 640x427; карточка `d28fe300-5ed0-4d7d-84a5-9f5cacf22096-card.webp` — 640x427
- 12: `60cecbc7-5297-4b15-8303-93b26e022c20.webp` — 1600x1067; карточка `60cecbc7-5297-4b15-8303-93b26e022c20-card.webp` — 800x533

### Nike Air Jordan 1 Retro High OG University (`ochki-midnight`) — 11 фото

- 1 (главное): `f6c95374-25bf-43d3-be1b-a0f8c3b6eb6b.webp` — 1600x1067; карточка `f6c95374-25bf-43d3-be1b-a0f8c3b6eb6b-card.webp` — 800x533
- 2: `96df07f4-c665-45ee-93b3-e37475e86853.webp` — 1600x1067; карточка `96df07f4-c665-45ee-93b3-e37475e86853-card.webp` — 800x533
- 3: `de45b3bb-9325-4b49-a748-5b01ac37a9c9.webp` — 1600x1067; карточка `de45b3bb-9325-4b49-a748-5b01ac37a9c9-card.webp` — 800x533
- 4: `03a36703-27e9-4838-854d-3093cd0fd026.webp` — 1600x1067; карточка `03a36703-27e9-4838-854d-3093cd0fd026-card.webp` — 800x533
- 5: `b3eda6e4-058b-4e68-8a3e-3ab01d5a7043.webp` — 1600x1067; карточка `b3eda6e4-058b-4e68-8a3e-3ab01d5a7043-card.webp` — 800x533
- 6: `d690cb3f-26b1-47e1-840d-97cdd9c13fa5.webp` — 1600x1067; карточка `d690cb3f-26b1-47e1-840d-97cdd9c13fa5-card.webp` — 800x533
- 7: `d734b9e0-e816-4f2e-8e92-d751812aaa1d.webp` — 1600x1067; карточка `d734b9e0-e816-4f2e-8e92-d751812aaa1d-card.webp` — 800x533
- 8: `c6877ad9-5c9b-4ac9-991e-e361b7bbc964.webp` — 1600x1067; карточка `c6877ad9-5c9b-4ac9-991e-e361b7bbc964-card.webp` — 800x533
- 9: `c083ddff-4802-4174-a7c6-484d6f9e8a18.webp` — 1600x1067; карточка `c083ddff-4802-4174-a7c6-484d6f9e8a18-card.webp` — 800x533
- 10: `b93956eb-e39a-44b5-8bff-ec37e10f120e.webp` — 1600x1067; карточка `b93956eb-e39a-44b5-8bff-ec37e10f120e-card.webp` — 800x533
- 11: `a847b302-ccea-47b6-bf0d-7ec2406226ef.webp` — 1600x1067; карточка `a847b302-ccea-47b6-bf0d-7ec2406226ef-card.webp` — 800x533

### Ralph Lauren Polo Ing (`kozhanaia-kurtka-biker-black`) — 7 фото

- 1 (главное): `058585b8-870e-4e77-9c81-4e09003edeb6.webp` — 800x800; карточка `058585b8-870e-4e77-9c81-4e09003edeb6-card.webp` — 800x800 **[low-byte-density-review-visually]**
- 2: `de0bcd67-1817-44d6-9456-16f917a16ba7.webp` — 800x800; карточка `de0bcd67-1817-44d6-9456-16f917a16ba7-card.webp` — 800x800
- 3: `4ebe6bcf-a5b7-4e81-a1e1-7526b66cf887.webp` — 800x800; карточка `4ebe6bcf-a5b7-4e81-a1e1-7526b66cf887-card.webp` — 800x800
- 4: `aae9e2b4-de44-4d10-86ad-e689ab6f2e78.webp` — 800x800; карточка `aae9e2b4-de44-4d10-86ad-e689ab6f2e78-card.webp` — 800x800
- 5: `aae43b19-a6f3-45ed-b58e-9b0567812c3c.webp` — 800x800; карточка `aae43b19-a6f3-45ed-b58e-9b0567812c3c-card.webp` — 800x800
- 6: `3077f70e-6e6d-4ac9-a060-fe312bbc4b1d.webp` — 800x800; карточка `3077f70e-6e6d-4ac9-a060-fe312bbc4b1d-card.webp` — 800x800
- 7: `3a0b7c64-b951-4398-a0af-e7a962d907bd.webp` — 800x800; карточка `3a0b7c64-b951-4398-a0af-e7a962d907bd-card.webp` — 800x800

### Moncler Logo Swearshirt (`puma-rs-x-white`) — 11 фото

- 1 (главное): `f1dd9737-5855-4386-b96e-819675a06a6f.webp` — 800x800; карточка `f1dd9737-5855-4386-b96e-819675a06a6f-card.webp` — 800x800
- 2: `2f1b4452-7630-4c45-984c-db7c67f16556.webp` — 800x800; карточка `2f1b4452-7630-4c45-984c-db7c67f16556-card.webp` — 800x800
- 3: `569bee76-acce-4e94-8643-3032f6284c07.webp` — 1080x1080; карточка `569bee76-acce-4e94-8643-3032f6284c07-card.webp` — 800x800
- 4: `a6f960a9-dc29-46c6-bef7-8ca2626851a9.webp` — 1080x1080; карточка `a6f960a9-dc29-46c6-bef7-8ca2626851a9-card.webp` — 800x800
- 5: `e8e8edbf-d271-40b4-b578-ad93252125b7.webp` — 800x800; карточка `e8e8edbf-d271-40b4-b578-ad93252125b7-card.webp` — 800x800
- 6: `0b9b25a9-3652-4c09-8ff0-2edba6a90b26.webp` — 800x800; карточка `0b9b25a9-3652-4c09-8ff0-2edba6a90b26-card.webp` — 800x800
- 7: `2600b8c7-17a4-4457-adce-75ea8d3d2be6.webp` — 800x800; карточка `2600b8c7-17a4-4457-adce-75ea8d3d2be6-card.webp` — 800x800
- 8: `60d1f80b-2547-4722-a06e-265f40f3d7d9.webp` — 800x800; карточка `60d1f80b-2547-4722-a06e-265f40f3d7d9-card.webp` — 800x800
- 9: `e683e117-55f2-4288-a4c2-eb78e271750d.webp` — 800x800; карточка `e683e117-55f2-4288-a4c2-eb78e271750d-card.webp` — 800x800
- 10: `8a0a73c9-18f8-4129-9df4-3c0035dbc0d3.webp` — 800x800; карточка `8a0a73c9-18f8-4129-9df4-3c0035dbc0d3-card.webp` — 800x800
- 11: `22fded8d-56fe-4676-ab60-584e8d147a1c.webp` — 800x600; карточка `22fded8d-56fe-4676-ab60-584e8d147a1c-card.webp` — 800x600

## Tracked seed snapshot — все товары и файлы фотографий

### Nike Air Force 1 '07 White (`nike-air-force-1-07-white`) — 9 фото

- 1 (главное): `f307b66f-94cf-4a18-9a04-9e8930f9fe0b.webp` — 1600x2000; карточка `f307b66f-94cf-4a18-9a04-9e8930f9fe0b-card.webp` — 800x1000
- 2: `685f6005-b4d3-4259-8339-1815e7dbac8b.webp` — 1600x2000; карточка `685f6005-b4d3-4259-8339-1815e7dbac8b-card.webp` — 800x1000
- 3: `16191e21-b6f2-4b64-8d6d-2ebd49a8c16d.webp` — 1600x2000; карточка `16191e21-b6f2-4b64-8d6d-2ebd49a8c16d-card.webp` — 800x1000
- 4: `d097ff63-9f72-4e95-a892-28e8931d92ae.webp` — 1600x2000; карточка `d097ff63-9f72-4e95-a892-28e8931d92ae-card.webp` — 800x1000
- 5: `48f49cee-0724-4170-b418-16ac43e823f9.webp` — 1600x2000; карточка `48f49cee-0724-4170-b418-16ac43e823f9-card.webp` — 800x1000
- 6: `43e7db53-efd8-47bb-abd8-d9ebf297fc80.webp` — 1600x2000; карточка `43e7db53-efd8-47bb-abd8-d9ebf297fc80-card.webp` — 800x1000
- 7: `7381e7fd-e5ae-4568-abbd-47f0dd61fa0e.webp` — 1600x2000; карточка `7381e7fd-e5ae-4568-abbd-47f0dd61fa0e-card.webp` — 800x1000
- 8: `47fb7897-d641-4581-ac45-c1fe1e110e6c.webp` — 1600x2000; карточка `47fb7897-d641-4581-ac45-c1fe1e110e6c-card.webp` — 800x1000
- 9: `150f3f58-ebeb-433b-a9ae-5e685a2b8859.webp` — 1600x2000; карточка `150f3f58-ebeb-433b-a9ae-5e685a2b8859-card.webp` — 800x1000

### Louis Vuitton Damier Beanie (`nike-air-max-1-university-red`) — 9 фото

- 1 (главное): `c18667ed-0ecd-48aa-ab58-2f9f6a39f2c6.webp` — 655x610; карточка `c18667ed-0ecd-48aa-ab58-2f9f6a39f2c6-card.webp` — 655x610
- 2: `0ddae800-205a-491d-b02e-fdfb009f93dc.webp` — 1000x1000; карточка `0ddae800-205a-491d-b02e-fdfb009f93dc-card.webp` — 800x800
- 3: `4916090b-6f29-450a-ba79-b32682b90cee.webp` — 555x623; карточка `4916090b-6f29-450a-ba79-b32682b90cee-card.webp` — 555x623
- 4: `d3d34060-31ed-41c1-a9a1-28c8001d07fc.webp` — 539x628; карточка `d3d34060-31ed-41c1-a9a1-28c8001d07fc-card.webp` — 539x628
- 5: `4cea4552-ac8f-40fc-b963-a8c606f69549.webp` — 588x634; карточка `4cea4552-ac8f-40fc-b963-a8c606f69549-card.webp` — 588x634
- 6: `b9578682-3255-49bd-b758-baf101de15c4.webp` — 563x631; карточка `b9578682-3255-49bd-b758-baf101de15c4-card.webp` — 563x631
- 7: `dd6d2a6e-d87e-49d7-ba65-f2e64fb16648.webp` — 1074x1074; карточка `dd6d2a6e-d87e-49d7-ba65-f2e64fb16648-card.webp` — 800x800
- 8: `d1f01009-c22d-4872-b455-582d1eace28d.webp` — 1440x1920; карточка `d1f01009-c22d-4872-b455-582d1eace28d-card.webp` — 750x1000
- 9: `6c1368ae-59ad-4e88-8d12-544bb0b4f05d.webp` — 1440x1920; карточка `6c1368ae-59ad-4e88-8d12-544bb0b4f05d-card.webp` — 750x1000

### Nike Air Max Plus Tn Triple Black (`nike-air-force-1-07-wheat`) — 9 фото

- 1: `fdc8ec4d-37fc-4e38-b9b0-304be1e0ec13.webp` — 640x427; карточка `fdc8ec4d-37fc-4e38-b9b0-304be1e0ec13-card.webp` — 640x427
- 2: `b32873a2-0853-4cf3-889e-951163e7ee01.webp` — 640x427; карточка `b32873a2-0853-4cf3-889e-951163e7ee01-card.webp` — 640x427
- 3: `6a8536e1-042e-43b4-82a9-1b5959ea0480.webp` — 640x427; карточка `6a8536e1-042e-43b4-82a9-1b5959ea0480-card.webp` — 640x427
- 4: `ac57cc3c-a353-4b6e-b248-c560f578f814.webp` — 640x427; карточка `ac57cc3c-a353-4b6e-b248-c560f578f814-card.webp` — 640x427
- 5: `86b9f8f9-6dd9-4287-9040-77c2231c022f.webp` — 640x427; карточка `86b9f8f9-6dd9-4287-9040-77c2231c022f-card.webp` — 640x427
- 6: `c2c3e4df-5e12-4260-baad-579ba6b15d05.webp` — 640x427; карточка `c2c3e4df-5e12-4260-baad-579ba6b15d05-card.webp` — 640x427
- 7: `aa2db787-4ed7-4ed8-8192-f1b3d2816d59.webp` — 640x427; карточка `aa2db787-4ed7-4ed8-8192-f1b3d2816d59-card.webp` — 640x427
- 8: `27d8404b-b3b3-413b-a925-7a74160ced54.webp` — 640x427; карточка `27d8404b-b3b3-413b-a925-7a74160ced54-card.webp` — 640x427
- 9 (главное): `37346221-1660-4498-8404-bbe0590d7f7b.webp` — 640x427; карточка `37346221-1660-4498-8404-bbe0590d7f7b-card.webp` — 640x427

### Nike Tech Fleese (`hudi-steal-this-essential`) — 8 фото

- 1: `c3976335-02e9-409c-8ec6-7327d59a8fee.webp` — 400x400; карточка `c3976335-02e9-409c-8ec6-7327d59a8fee-card.webp` — 400x400
- 2: `6f23cfd9-416b-4c58-a5e8-6dbc1b5a5d99.webp` — 400x401; карточка `6f23cfd9-416b-4c58-a5e8-6dbc1b5a5d99-card.webp` — 400x401
- 3: `c921c2ac-5ea4-476c-bb58-9ffb4eaea150.webp` — 400x401; карточка `c921c2ac-5ea4-476c-bb58-9ffb4eaea150-card.webp` — 400x401
- 4: `db4099c6-1d71-417b-aa20-c6e1fd1b0756.webp` — 400x400; карточка `db4099c6-1d71-417b-aa20-c6e1fd1b0756-card.webp` — 400x400
- 5: `0c06f8e2-8a8d-4827-8171-47dad3a1c1b7.webp` — 400x400; карточка `0c06f8e2-8a8d-4827-8171-47dad3a1c1b7-card.webp` — 400x400
- 6: `d920e5ae-d02e-43a5-b523-1d30112056c9.webp` — 400x400; карточка `d920e5ae-d02e-43a5-b523-1d30112056c9-card.webp` — 400x400
- 7: `9ecdb37e-dc7e-4c50-b843-c76d7037a87f.webp` — 400x400; карточка `9ecdb37e-dc7e-4c50-b843-c76d7037a87f-card.webp` — 400x400
- 8 (главное): `606d2071-952c-4a3e-bdb6-03f92595a648.webp` — 400x480; карточка `606d2071-952c-4a3e-bdb6-03f92595a648-card.webp` — 400x480

### Goyard Saint-Sulpice (`futbolka-steal-this-original`) — 12 фото

- 1 (главное): `fb542e18-5c2e-4f5d-85d6-3e4546255f5a.webp` — 1440x1598; карточка `fb542e18-5c2e-4f5d-85d6-3e4546255f5a-card.webp` — 800x888
- 2: `bf067a39-628f-463b-a909-c85e305dee49.webp` — 400x400; карточка `bf067a39-628f-463b-a909-c85e305dee49-card.webp` — 400x400
- 3: `4b485f03-2667-4651-920c-2ef964069e27.webp` — 400x400; карточка `4b485f03-2667-4651-920c-2ef964069e27-card.webp` — 400x400
- 4: `6b2d1908-c744-44b7-89e2-aee342e4b53d.webp` — 400x400; карточка `6b2d1908-c744-44b7-89e2-aee342e4b53d-card.webp` — 400x400
- 5: `fed7aa49-de05-4492-b245-35c03357816f.webp` — 400x400; карточка `fed7aa49-de05-4492-b245-35c03357816f-card.webp` — 400x400
- 6: `2ca37e64-bdfa-4469-ae2b-1fd018ce2c14.webp` — 400x400; карточка `2ca37e64-bdfa-4469-ae2b-1fd018ce2c14-card.webp` — 400x400
- 7: `eb0d5a60-f63b-45ca-ade2-f4105f8052cc.webp` — 400x400; карточка `eb0d5a60-f63b-45ca-ade2-f4105f8052cc-card.webp` — 400x400
- 8: `cf0d9d23-9f26-4694-940d-e4c9d79c2e3f.webp` — 400x400; карточка `cf0d9d23-9f26-4694-940d-e4c9d79c2e3f-card.webp` — 400x400
- 9: `6fd62e36-8cd9-4b8c-9599-fdefc70795d7.webp` — 800x800; карточка `6fd62e36-8cd9-4b8c-9599-fdefc70795d7-card.webp` — 800x800
- 10: `fdc0b23d-a6ca-455d-b3b4-a0317f02d97c.webp` — 1600x1600; карточка `fdc0b23d-a6ca-455d-b3b4-a0317f02d97c-card.webp` — 800x800
- 11: `3873ea0d-cdbb-462f-aa98-7b0ed3a6bc6c.webp` — 400x400; карточка `3873ea0d-cdbb-462f-aa98-7b0ed3a6bc6c-card.webp` — 400x400
- 12: `32052188-f2d7-4b4f-ba65-c8ea56b37575.webp` — 400x400; карточка `32052188-f2d7-4b4f-ba65-c8ea56b37575-card.webp` — 400x400

### Adidas Campus 00s (`ryukzak-padded-navy`) — 12 фото

- 1 (главное): `5657f2c6-b51f-4190-af27-51069b4ded28.webp` — 640x853; карточка `5657f2c6-b51f-4190-af27-51069b4ded28-card.webp` — 640x853
- 2: `6ff1be92-e7b1-4a8e-b859-53c4e5e3f437.webp` — 640x853; карточка `6ff1be92-e7b1-4a8e-b859-53c4e5e3f437-card.webp` — 640x853
- 3: `81938016-da0b-4181-aa90-767ac32764c5.webp` — 640x853; карточка `81938016-da0b-4181-aa90-767ac32764c5-card.webp` — 640x853
- 4: `4da4f216-af2c-413a-8862-2deb08ebe5bc.webp` — 640x853; карточка `4da4f216-af2c-413a-8862-2deb08ebe5bc-card.webp` — 640x853
- 5: `48d0df39-2721-43d2-a38b-b4f3a7096310.webp` — 640x427; карточка `48d0df39-2721-43d2-a38b-b4f3a7096310-card.webp` — 640x427
- 6: `bc3042bc-7731-4106-b11a-c8d1eb20d5ba.webp` — 640x427; карточка `bc3042bc-7731-4106-b11a-c8d1eb20d5ba-card.webp` — 640x427
- 7: `3a6f0494-f29e-43af-8e71-8f60cfc2b51f.webp` — 640x427; карточка `3a6f0494-f29e-43af-8e71-8f60cfc2b51f-card.webp` — 640x427
- 8: `26747dd6-899f-4fb7-99db-fd1aa9375525.webp` — 640x427; карточка `26747dd6-899f-4fb7-99db-fd1aa9375525-card.webp` — 640x427
- 9: `dd23524e-ccb2-49eb-a779-5e600fcb8dae.webp` — 640x427; карточка `dd23524e-ccb2-49eb-a779-5e600fcb8dae-card.webp` — 640x427
- 10: `580b8125-5f98-4f6e-942a-0856531bf320.webp` — 640x427; карточка `580b8125-5f98-4f6e-942a-0856531bf320-card.webp` — 640x427
- 11: `cf8b17c5-ce92-4e5a-bdce-70ae921f8741.webp` — 640x427; карточка `cf8b17c5-ce92-4e5a-bdce-70ae921f8741-card.webp` — 640x427
- 12: `e8a68c13-14d7-43c8-ba60-ae4df688dc7e.webp` — 640x427; карточка `e8a68c13-14d7-43c8-ba60-ae4df688dc7e-card.webp` — 640x427

### Denim Tears hoodie (`kepka-classic-white`) — 12 фото

- 1 (главное): `b591a96a-08bd-4064-b681-d67fd5ab798e.webp` — 1280x1280; карточка `b591a96a-08bd-4064-b681-d67fd5ab798e-card.webp` — 800x800
- 2: `4939f8a5-3ea2-45e6-9e02-dbbcaebb01fe.webp` — 1280x1280; карточка `4939f8a5-3ea2-45e6-9e02-dbbcaebb01fe-card.webp` — 800x800
- 3: `25f2897a-e7e9-4619-b821-3f9fc39c06df.webp` — 1280x1280; карточка `25f2897a-e7e9-4619-b821-3f9fc39c06df-card.webp` — 800x800
- 4: `30a2e5b2-9696-4258-9c80-a80c9fe21e23.webp` — 1280x1280; карточка `30a2e5b2-9696-4258-9c80-a80c9fe21e23-card.webp` — 800x800
- 5: `e491773d-68c0-4d78-a53a-437450883c28.webp` — 400x400; карточка `e491773d-68c0-4d78-a53a-437450883c28-card.webp` — 400x400
- 6: `2ba8353e-c6df-4fbe-94f5-b19e11e80ee1.webp` — 400x400; карточка `2ba8353e-c6df-4fbe-94f5-b19e11e80ee1-card.webp` — 400x400
- 7: `79e8c86a-864b-4d08-81c7-ca2b1c7dbea6.webp` — 1280x1280; карточка `79e8c86a-864b-4d08-81c7-ca2b1c7dbea6-card.webp` — 800x800
- 8: `444594b4-39e1-40e4-a9b9-2b6dfe1e6594.webp` — 1280x1280; карточка `444594b4-39e1-40e4-a9b9-2b6dfe1e6594-card.webp` — 800x800
- 9: `93058e30-3016-460d-a84a-13cb90f69bea.webp` — 400x400; карточка `93058e30-3016-460d-a84a-13cb90f69bea-card.webp` — 400x400
- 10: `b61e3473-fc93-4041-a5c0-31a9d3f8b677.webp` — 1280x1280; карточка `b61e3473-fc93-4041-a5c0-31a9d3f8b677-card.webp` — 800x800
- 11: `a378e362-4907-42ca-9651-265e12ed294d.webp` — 400x400; карточка `a378e362-4907-42ca-9651-265e12ed294d-card.webp` — 400x400
- 12: `8084267f-238c-449b-8b8f-cea0731b6b2e.webp` — 400x400; карточка `8084267f-238c-449b-8b8f-cea0731b6b2e-card.webp` — 400x400

### Nike Shox TL Triple Black (`karhu-fusion-2-0`) — 12 фото

- 1 (главное): `6a0f6d94-c623-4047-a891-fabb1b698607.webp` — 640x427; карточка `6a0f6d94-c623-4047-a891-fabb1b698607-card.webp` — 640x427
- 2: `c21eb39a-44f4-4e03-84ad-251b6512c48b.webp` — 491x321; карточка `c21eb39a-44f4-4e03-84ad-251b6512c48b-card.webp` — 491x321
- 3: `0b6d46ec-94e1-4509-b015-e191bfcb72a6.webp` — 531x307; карточка `0b6d46ec-94e1-4509-b015-e191bfcb72a6-card.webp` — 531x307
- 4: `ef047d3f-b31a-4c3c-b7e0-836553d8d092.webp` — 472x293; карточка `ef047d3f-b31a-4c3c-b7e0-836553d8d092-card.webp` — 472x293
- 5: `583bdad0-f795-496e-96c7-f23ed5563e47.webp` — 491x324; карточка `583bdad0-f795-496e-96c7-f23ed5563e47-card.webp` — 491x324
- 6: `b7876694-4163-488a-853c-934647ed88dc.webp` — 640x853; карточка `b7876694-4163-488a-853c-934647ed88dc-card.webp` — 640x853
- 7: `2b4cefe5-e835-40e8-b976-0af9512a6817.webp` — 640x427; карточка `2b4cefe5-e835-40e8-b976-0af9512a6817-card.webp` — 640x427
- 8: `3012116b-c8e0-4f52-8db9-19bc78bea137.webp` — 640x427; карточка `3012116b-c8e0-4f52-8db9-19bc78bea137-card.webp` — 640x427
- 9: `538fa49c-ea85-4e79-8682-a932badf4b5b.webp` — 640x427; карточка `538fa49c-ea85-4e79-8682-a932badf4b5b-card.webp` — 640x427
- 10: `5f40ceef-376f-4872-a7a3-50f3c45f1d40.webp` — 640x427; карточка `5f40ceef-376f-4872-a7a3-50f3c45f1d40-card.webp` — 640x427
- 11: `cf5d1512-19c2-4086-81dc-c9dcebedf120.webp` — 640x427; карточка `cf5d1512-19c2-4086-81dc-c9dcebedf120-card.webp` — 640x427
- 12: `60001d84-4672-485a-b9b9-57eb4872e21e.webp` — 1080x720; карточка `60001d84-4672-485a-b9b9-57eb4872e21e-card.webp` — 800x533

### Nike Air Max 95 (`vans-old-skool-burgundy`) — 12 фото

- 1 (главное): `d90753fe-bde7-4590-9a2f-920bf30e10a9.webp` — 640x427; карточка `d90753fe-bde7-4590-9a2f-920bf30e10a9-card.webp` — 640x427
- 2: `85a6f63e-badb-494e-a3c0-7b0d58896c1c.webp` — 640x427; карточка `85a6f63e-badb-494e-a3c0-7b0d58896c1c-card.webp` — 640x427
- 3: `cfdfabe1-d790-4014-b08e-394aacdfc40b.webp` — 640x427; карточка `cfdfabe1-d790-4014-b08e-394aacdfc40b-card.webp` — 640x427
- 4: `977861b3-ab60-47f2-89f7-6eafbd854ed6.webp` — 640x427; карточка `977861b3-ab60-47f2-89f7-6eafbd854ed6-card.webp` — 640x427
- 5: `4adc9535-e492-4b9c-a60c-e33b290c11cf.webp` — 640x427; карточка `4adc9535-e492-4b9c-a60c-e33b290c11cf-card.webp` — 640x427
- 6: `b6d26d22-167f-4fee-81cf-afbfaa847773.webp` — 640x427; карточка `b6d26d22-167f-4fee-81cf-afbfaa847773-card.webp` — 640x427
- 7: `54b50e11-fa37-42c8-bc6d-97e613bfd2b2.webp` — 640x427; карточка `54b50e11-fa37-42c8-bc6d-97e613bfd2b2-card.webp` — 640x427
- 8: `cdfbef64-529b-4475-83a2-210761da5e3b.webp` — 640x427; карточка `cdfbef64-529b-4475-83a2-210761da5e3b-card.webp` — 640x427
- 9: `a2fec25d-a9cf-4878-b120-1bf3ee4b7095.webp` — 640x427; карточка `a2fec25d-a9cf-4878-b120-1bf3ee4b7095-card.webp` — 640x427
- 10: `4363c92b-7b79-40aa-8799-079034e95e07.webp` — 640x427; карточка `4363c92b-7b79-40aa-8799-079034e95e07-card.webp` — 640x427
- 11: `d28fe300-5ed0-4d7d-84a5-9f5cacf22096.webp` — 640x427; карточка `d28fe300-5ed0-4d7d-84a5-9f5cacf22096-card.webp` — 640x427
- 12: `60cecbc7-5297-4b15-8303-93b26e022c20.webp` — 1600x1067; карточка `60cecbc7-5297-4b15-8303-93b26e022c20-card.webp` — 800x533

### Nike Air Jordan 1 Retro High OG University (`ochki-midnight`) — 11 фото

- 1 (главное): `f6c95374-25bf-43d3-be1b-a0f8c3b6eb6b.webp` — 1600x1067; карточка `f6c95374-25bf-43d3-be1b-a0f8c3b6eb6b-card.webp` — 800x533
- 2: `96df07f4-c665-45ee-93b3-e37475e86853.webp` — 1600x1067; карточка `96df07f4-c665-45ee-93b3-e37475e86853-card.webp` — 800x533
- 3: `de45b3bb-9325-4b49-a748-5b01ac37a9c9.webp` — 1600x1067; карточка `de45b3bb-9325-4b49-a748-5b01ac37a9c9-card.webp` — 800x533
- 4: `03a36703-27e9-4838-854d-3093cd0fd026.webp` — 1600x1067; карточка `03a36703-27e9-4838-854d-3093cd0fd026-card.webp` — 800x533
- 5: `b3eda6e4-058b-4e68-8a3e-3ab01d5a7043.webp` — 1600x1067; карточка `b3eda6e4-058b-4e68-8a3e-3ab01d5a7043-card.webp` — 800x533
- 6: `d690cb3f-26b1-47e1-840d-97cdd9c13fa5.webp` — 1600x1067; карточка `d690cb3f-26b1-47e1-840d-97cdd9c13fa5-card.webp` — 800x533
- 7: `d734b9e0-e816-4f2e-8e92-d751812aaa1d.webp` — 1600x1067; карточка `d734b9e0-e816-4f2e-8e92-d751812aaa1d-card.webp` — 800x533
- 8: `c6877ad9-5c9b-4ac9-991e-e361b7bbc964.webp` — 1600x1067; карточка `c6877ad9-5c9b-4ac9-991e-e361b7bbc964-card.webp` — 800x533
- 9: `c083ddff-4802-4174-a7c6-484d6f9e8a18.webp` — 1600x1067; карточка `c083ddff-4802-4174-a7c6-484d6f9e8a18-card.webp` — 800x533
- 10: `b93956eb-e39a-44b5-8bff-ec37e10f120e.webp` — 1600x1067; карточка `b93956eb-e39a-44b5-8bff-ec37e10f120e-card.webp` — 800x533
- 11: `a847b302-ccea-47b6-bf0d-7ec2406226ef.webp` — 1600x1067; карточка `a847b302-ccea-47b6-bf0d-7ec2406226ef-card.webp` — 800x533

### Ralph Lauren Polo Ing (`kozhanaia-kurtka-biker-black`) — 7 фото

- 1 (главное): `058585b8-870e-4e77-9c81-4e09003edeb6.webp` — 800x800; карточка `058585b8-870e-4e77-9c81-4e09003edeb6-card.webp` — 800x800 **[low-byte-density-review-visually]**
- 2: `de0bcd67-1817-44d6-9456-16f917a16ba7.webp` — 800x800; карточка `de0bcd67-1817-44d6-9456-16f917a16ba7-card.webp` — 800x800
- 3: `4ebe6bcf-a5b7-4e81-a1e1-7526b66cf887.webp` — 800x800; карточка `4ebe6bcf-a5b7-4e81-a1e1-7526b66cf887-card.webp` — 800x800
- 4: `aae9e2b4-de44-4d10-86ad-e689ab6f2e78.webp` — 800x800; карточка `aae9e2b4-de44-4d10-86ad-e689ab6f2e78-card.webp` — 800x800
- 5: `aae43b19-a6f3-45ed-b58e-9b0567812c3c.webp` — 800x800; карточка `aae43b19-a6f3-45ed-b58e-9b0567812c3c-card.webp` — 800x800
- 6: `3077f70e-6e6d-4ac9-a060-fe312bbc4b1d.webp` — 800x800; карточка `3077f70e-6e6d-4ac9-a060-fe312bbc4b1d-card.webp` — 800x800
- 7: `3a0b7c64-b951-4398-a0af-e7a962d907bd.webp` — 800x800; карточка `3a0b7c64-b951-4398-a0af-e7a962d907bd-card.webp` — 800x800

### Moncler Logo Swearshirt (`puma-rs-x-white`) — 11 фото

- 1 (главное): `f1dd9737-5855-4386-b96e-819675a06a6f.webp` — 800x800; карточка `f1dd9737-5855-4386-b96e-819675a06a6f-card.webp` — 800x800
- 2: `2f1b4452-7630-4c45-984c-db7c67f16556.webp` — 800x800; карточка `2f1b4452-7630-4c45-984c-db7c67f16556-card.webp` — 800x800
- 3: `569bee76-acce-4e94-8643-3032f6284c07.webp` — 1080x1080; карточка `569bee76-acce-4e94-8643-3032f6284c07-card.webp` — 800x800
- 4: `a6f960a9-dc29-46c6-bef7-8ca2626851a9.webp` — 1080x1080; карточка `a6f960a9-dc29-46c6-bef7-8ca2626851a9-card.webp` — 800x800
- 5: `e8e8edbf-d271-40b4-b578-ad93252125b7.webp` — 800x800; карточка `e8e8edbf-d271-40b4-b578-ad93252125b7-card.webp` — 800x800
- 6: `0b9b25a9-3652-4c09-8ff0-2edba6a90b26.webp` — 800x800; карточка `0b9b25a9-3652-4c09-8ff0-2edba6a90b26-card.webp` — 800x800
- 7: `2600b8c7-17a4-4457-adce-75ea8d3d2be6.webp` — 800x800; карточка `2600b8c7-17a4-4457-adce-75ea8d3d2be6-card.webp` — 800x800
- 8: `60d1f80b-2547-4722-a06e-265f40f3d7d9.webp` — 800x800; карточка `60d1f80b-2547-4722-a06e-265f40f3d7d9-card.webp` — 800x800
- 9: `e683e117-55f2-4288-a4c2-eb78e271750d.webp` — 800x800; карточка `e683e117-55f2-4288-a4c2-eb78e271750d-card.webp` — 800x800
- 10: `8a0a73c9-18f8-4129-9df4-3c0035dbc0d3.webp` — 800x800; карточка `8a0a73c9-18f8-4129-9df4-3c0035dbc0d3-card.webp` — 800x800
- 11: `22fded8d-56fe-4676-ab60-584e8d147a1c.webp` — 800x600; карточка `22fded8d-56fe-4676-ab60-584e8d147a1c-card.webp` — 800x600

## Исходные фотографии демо-сидов

- **Nike Air Force 1 '07 Wheat** (`af1-wheat/`): 3 файлов (1600×2000, 1200×1500): `01.jpg`, `02.jpg`, `03.jpg`
- **Nike Air Force 1 '07 White** (`af1-white/`): 9 файлов (1600×2000): `01.jpg`, `02.jpg`, `03.jpg`, `04.jpg`, `05.jpg`, `06.jpg`, `07.jpg`, `08.jpg`, `09.jpg`
- **Nike Air Max 1 University Red** (`air-max-red/`): 3 файлов (1600×2000, 1200×1500): `01.jpg`, `02.jpg`, `03.jpg`
- **Рюкзак Padded Navy** (`backpack-padded/`): 3 файлов (1600×2000, 1200×1500): `01.jpg`, `02.jpg`, `03.jpg`
- **Кожаная куртка Biker Black** (`biker-jacket/`): 3 файлов (1600×2000, 1200×1500): `01.jpg`, `02.jpg`, `03.jpg`
- **Кепка Classic White** (`cap-classic/`): 3 файлов (1600×2000, 1200×1500): `01.jpg`, `02.jpg`, `03.jpg`
- **Худи STEAL this. Essential** (`hoodie-essential/`): 3 файлов (1600×2000, 1200×1500): `01.jpg`, `02.jpg`, `03.jpg`
- **Karhu Fusion 2.0** (`karhu-fusion/`): 3 файлов (1600×2000, 1200×1500): `01.jpg`, `02.jpg`, `03.jpg`
- **Puma RS-X White** (`puma-rsx/`): 3 файлов (1600×2000, 1200×1500): `01.jpg`, `02.jpg`, `03.jpg`
- **Очки Midnight** (`sunglasses-midnight/`): 3 файлов (1600×2000, 1200×1500): `01.jpg`, `02.jpg`, `03.jpg`
- **Футболка STEAL this. Original** (`tee-original/`): 3 файлов (1600×2000, 1200×1500): `01.jpg`, `02.jpg`, `03.jpg`
- **Vans Old Skool Burgundy** (`vans-old-skool/`): 3 файлов (1600×2000, 1200×1500): `01.jpg`, `02.jpg`, `03.jpg`

## Подробности расхождения каталогов

- **Adidas Campus 00s** (`ryukzak-padded-navy`): в локальной БД 8 фото, в snapshot 12; относительный порядок совпадающих кадров изменён: нет.
  - Только в БД: нет.
  - Только в snapshot: `5657f2c6-b51f-4190-af27-51069b4ded28.webp` (#1), `6ff1be92-e7b1-4a8e-b859-53c4e5e3f437.webp` (#2), `81938016-da0b-4181-aa90-767ac32764c5.webp` (#3), `4da4f216-af2c-413a-8862-2deb08ebe5bc.webp` (#4).

## Обработка и отдача

- Локального AI-апскейлера или модели нет. Sharp доступен для чтения метаданных, изменения размера с сохранением пропорций и кодирования WebP, но он не восстанавливает детали с помощью AI.
- Текущая обработка загрузок создаёт WebP полного размера/карточки с quality 86/82 и `fit: inside`, без увеличения. Пропорции сохраняются, кадр не обрезается, но потерянные в маленьком исходнике детали не появляются.
- Аудит не менял байты изображений, строки БД, `data/`, `seed-snapshot/` или настройки синхронизации приватного репозитория.
- Для резервной копии и подготовки низкого разрешения к внешнему апскейлу используйте `docs/product-image-upscale-workflow.md` и `scripts/stage-product-image-upscale.mjs`. Перед заменой обязательно вручную проверьте результат.
