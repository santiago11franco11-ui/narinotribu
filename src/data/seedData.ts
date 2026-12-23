import type { CommunityPost, Expedition, Guide, Product, SiteConfig, UserReview } from '../types/tribu';

// Catalogo publico actual de Narino Tribu (sin datos personales ni credenciales).
// Mantiene siempre la vista real incluso sin conexion o si Firestore alcanza su cuota diaria.
export const SEED_EXPEDITIONS: Expedition[] = [
  {
    "mealOptions": [
      "Estándar",
      "Vegetariana",
      "Vegana"
    ],
    "mealEnabled": false,
    "itinerary": [
      {
        "activity": "Encuentro y salida hacia la ruta",
        "time": "06:00"
      },
      {
        "time": "14:00",
        "activity": "Cierre y regreso"
      }
    ],
    "guideName": "Juandaventuras",
    "minorMaxAge": 17,
    "meetingPoint": "Plaza de Nariño, Pasto · 11:00PM",
    "groupDiscountPercent": 0,
    "groupDiscountTiers": [],
    "guideId": "guide-3346884e",
    "minorDiscountPercent": 0,
    "groupDiscountMinSpots": null,
    "description": "🌋 *ASCENSO AL VOLCÁN CHILES*\n\nConquista la montaña de la frontera Ecuador junto a *Nariño Tribu* \n*RNT: 299665*\n🤝 Asesores en ventas: *JuandAventuras y Explora Sin Fronteras*\n\n🏔️ *Cumbre:* 4.748 msnm\n\n💰 *Valor:* $150.000\n\n✅ *El tour incluye*\n🚍 Transporte ida y regreso\n👨‍🦯 Líder de expedición\n🍝Almuerzo\n⛑️ Primeros auxilios\n🏅Medalla\n\nLlevar comida para desayunar en la Cumbre. \n\n🕒 *Itinerario*\n\n📍 *Salida sábado desde Pasto:* 11:00 pm plaza Nariño\n\n📍 *Salida sábado desde Pasto:* 1:00 am recogida Ipiales puente Rumichaca\n\n📍 *Llegada al refugió chiles:*\n3:00 am\n\n🥾 *Inicio del ascenso:*\n3:30 am\n\n⏱️ *Tiempo estimado de caminata*\n• Subida: 3 a 4 horas\n• Bajada: 4 horas\n\n📍 *Hora aproximada de llegada a Pasto:*\n4:00 pm\n\n💳 *Reserva de cupo*\nAPLICA TÉRMINOS Y CONDICIONES\n\n⚠️ *Política de cancelación*\n\nSi no puedes asistir debes informar *mínimo con una semana de anticipación para intentar vender su cupo*\n\n🌋 *Vive una experiencia única visitando la montaña más alta de Nariño.*",
    "altitudeMeters": 4748,
    "municipality": "Frontera, Nariño -Ecuador",
    "totalSpots": 20,
    "isPromo": true,
    "departures": [
      {
        "id": "dep-new-mxk0xhv1",
        "dateISO": "2027-01-17",
        "dateLabel": "17 Ene 2027",
        "totalSpots": 20,
        "availableSpots": 20
      }
    ],
    "ecosystem": "Volcán",
    "dateLabel": "17 Ene 2027",
    "subtitle": "Ruta de ecoturismo comunitario en Nariño",
    "duration": "1 día · 8 horas",
    "includes": [
      "Líder de expedición local certificado",
      "Seguro de asistencia en ruta",
      "Aporte comunitario"
    ],
    "difficulty": "Media",
    "dateISO": "2027-01-17",
    "availableSpots": 20,
    "id": "exp-b50e75b5",
    "featured": true,
    "slug": "volcan-chiles-5y4",
    "priceCOP": 150000,
    "imageUrl": "tribu-media://img_mxk0zzz9_0xm311",
    "title": "Volcan Chiles"
  },
  {
    "guideName": "Luis Guerrero",
    "itinerary": [
      {
        "activity": "Encuentro y salida hacia la ruta",
        "time": "06:00"
      },
      {
        "activity": "Cierre y regreso",
        "time": "14:00"
      }
    ],
    "availableSpots": 30,
    "minorDiscountPercent": 20,
    "description": "Recorrido acompañado por líderes de expedición locales de Nariño.",
    "groupDiscountPercent": 0,
    "mealEnabled": false,
    "minorMaxAge": 17,
    "mealOptions": [
      "Estándar",
      "Vegetariana",
      "Vegana"
    ],
    "meetingPoint": "Plaza de Nariño, Pasto · 09:00PM",
    "guideId": "guide-mateo",
    "totalSpots": 30,
    "groupDiscountMinSpots": null,
    "departures": [
      {
        "id": "dep-new-1",
        "dateISO": "2026-12-20",
        "dateLabel": "20 Dic 2026",
        "totalSpots": 30,
        "availableSpots": 30
      }
    ],
    "altitudeMeters": 4750,
    "dateISO": "2026-12-20",
    "ecosystem": "Volcán",
    "dateLabel": "20 Dic 2026",
    "difficulty": "Baja",
    "isPromo": false,
    "subtitle": "Ruta de ecoturismo comunitario en Nariño",
    "duration": "1 día · 8 horas",
    "includes": [
      "Líder de expedición local certificado",
      "Seguro de asistencia en ruta",
      "Aporte comunitario"
    ],
    "municipality": "Cayambe-Ecuador",
    "groupDiscountTiers": [],
    "id": "exp-bb5d36f6",
    "featured": false,
    "priceCOP": 300000,
    "imageUrl": "tribu-media://img_mxk0uc2a_ujchx8",
    "slug": "nevado-cayambe-hag",
    "title": "Nevado Cayambe"
  },
  {
    "isPromo": false,
    "departures": [
      {
        "id": "dep-new-1",
        "dateISO": "2026-02-14",
        "dateLabel": "14 Feb 2026",
        "totalSpots": 14,
        "availableSpots": 14
      }
    ],
    "totalSpots": 14,
    "description": "🏞️ *CAMINATA CASCADAS DE GENOY*\n🌿 ¡Vive una nueva aventura con Nariño Tribu Pasto! \n\n📍 *Destinos:*\n• Cascada Aguada 💦\n• Refugio 🌳\n\n💰 *VALOR POR PERSONA*\n$10.000\n\n📍 *PUNTO DE ENCUENTRO:*\nRumipamba \n⏰ Hora: 7:45 a. m.\n\n🎒 *¿QUÉ INCLUYE?*\n✅ Registro fotográfico \n✅ Líder de expedición\n✅ Primeros auxilios\n\n🥾 *¿QUÉ DEBES LLEVAR?*\n🔹 Ropa para mojarse\n🔹 Botas con buen agarre\n🔹 Desayuno\n🔹 Snacks\n🔹 Buena hidratación\n\n🚌 *TRANSPORTE:*\nAparte del valor de la caminata, debes llevar:\n• $2.700 para la ruta de ida.\n• $2.700 para la ruta de regreso.\n\n⏱️ *ITINERARIO*\n• Inicio de caminata: 9:00 a. m.\n• Tiempo de ida: 2 horas.\n• Tiempo de regreso: 3 horas.\n\n💳 *RESERVA DE CUPO*\nRealiza el pago total por Nequi:\n\n📲 3162270717\n👤 Luis Guerrero\n\nUna vez realizado el pago, envíanos el soporte junto con tus nombres y apellidos completos.\n\n🌄 ¡Prepárate para disfrutar de la naturaleza, las cascadas y una nueva aventura con Nariño Tribu!\n\n*¡Nos vemos en la montaña!* 🏔️",
    "difficulty": "Baja",
    "mealOptions": [
      "Estándar",
      "Vegetariana",
      "Vegana"
    ],
    "minorMaxAge": 17,
    "ecosystem": "Páramo",
    "dateLabel": "14 Feb 2026",
    "mealEnabled": false,
    "meetingPoint": "Plaza de Nariño, Pasto · 06:00",
    "altitudeMeters": 3100,
    "dateISO": "2026-02-14",
    "guideId": "guide-mateo",
    "groupDiscountPercent": 0,
    "groupDiscountTiers": [],
    "groupDiscountMinSpots": null,
    "municipality": "Pasto, Nariño",
    "minorDiscountPercent": 0,
    "guideName": "Luis Guerrero",
    "itinerary": [
      {
        "time": "06:00",
        "activity": "Encuentro y salida hacia la ruta"
      },
      {
        "time": "14:00",
        "activity": "Cierre y regreso"
      }
    ],
    "subtitle": "Ruta de ecoturismo comunitario en Nariño",
    "includes": [
      "Líder de expedición local certificado",
      "Seguro de asistencia en ruta",
      "Aporte comunitario"
    ],
    "duration": "1 día · 8 horas",
    "availableSpots": 14,
    "id": "exp-5fcbc055",
    "title": "Cascada del Refugio",
    "imageUrl": "tribu-media://img_mxie6t3a_9q2iqn",
    "slug": "cascada-del-refugio-asz",
    "priceCOP": 10000,
    "featured": false
  },
  {
    "totalSpots": 20,
    "departures": [
      {
        "id": "dep-new-mxibanga",
        "dateISO": "2027-01-17",
        "dateLabel": "17 Ene 2027",
        "totalSpots": 20,
        "availableSpots": 20
      }
    ],
    "isPromo": false,
    "altitudeMeters": 4640,
    "municipality": "Imbabura, Ecuador",
    "groupDiscountMinSpots": 8,
    "difficulty": "Alta",
    "dateISO": "2027-01-17",
    "includes": [
      "Líder de expedición local certificado",
      "Seguro de asistencia en ruta",
      "Aporte comunitario"
    ],
    "duration": "1 día · 8 horas",
    "dateLabel": "17 Ene 2027",
    "subtitle": "Ruta de ecoturismo comunitario en Nariño",
    "ecosystem": "Volcán",
    "minorDiscountPercent": 0,
    "guideId": "guide-mateo",
    "meetingPoint": "Plaza de Nariño, Pasto · 06:00",
    "availableSpots": 20,
    "mealOptions": [
      "Estándar",
      "Vegetariana",
      "Vegana"
    ],
    "mealEnabled": false,
    "minorMaxAge": 17,
    "guideName": "Luis Guerrero",
    "itinerary": [
      {
        "time": "06:00",
        "activity": "Encuentro y salida hacia la ruta"
      },
      {
        "time": "14:00",
        "activity": "Cierre y regreso"
      }
    ],
    "description": "🔥🏔️ *¡ASCENSO AL VOLCÁN IMBABURA – ECUADOR! 🇪🇨*🌋🥾\nNARIÑO TRIBU \nRNT:299665\n\n📅 *Domingo 22 de Noviembre*\n💰 *Valor por persona: $180.000*\n\n✨ *¿QUÉ INCLUYE?*\n✅ Transporte ida y regreso\n✅ Coordinador de viaje\n✅ Líder de expedición a cumbre\n✅ Almuerzo\n✅ Primeros auxilios\n✅ Medalla de participación 🏅\n\n🚌 *SALIDA DESDE PASTO:*\n📅 Sábado\n⏰ 7:00 p. m.\n\n🥪 *DESAYUNO:* Cada participante debe llevar su propio desayuno: sándwich, fruta y bebida caliente. *Evita llevar comida pesada.*\n\n🏔️ *¿CÓMO SERÁ LA AVENTURA?*\n\nLlegaremos a *Ibarra aproximadamente a las 3:30 a. m.* y continuaremos hasta el punto donde nos dejará el transporte.\n\n🌙 Desde allí iniciaremos una *caminata nocturna de aproximadamente 5 horas* hasta alcanzar la primera cumbre.\n⛰️ \n\n📸 Tendremos aproximadamente *20 minutos en la cumbre* para disfrutar, tomar fotografías y vivir este gran momento. Luego iniciaremos el descenso hasta el vehículo, tendremos nuestro almuerzo y emprenderemos el regreso a Pasto. 🇨🇴\n\n⚠️ *NIVEL DE DIFICULTAD:* 4/5\n🥾 Aventura de *media montaña*\n👤 *Apto para mayores de 15 años.*\n\n🎒 *EQUIPO OBLIGATORIO:*\n• Ropa de montaña (3 capas)\n• Bloqueador solar\n• Hidratación\n• Botas con buen agarre\n• Gorra\n• Impermeable\nOpcional:\nCasado y palo trekking. \n\n📲 *Nequi o DaviPlata:*\n*316 227 0717 – Luis Guerrero*\n\n📩 Envíanos el *soporte del pago + nombres y apellidos* para realizar tu registro.\n\n🌋 *¡ÚNETE A ESTA AVENTURA Y CONQUISTA EL VOLCÁN IMBABURA!*\n💪🏔️ *Nivel 4 de 5. ¿Estás listo para el reto?*🔥",
    "groupDiscountTiers": [
      {
        "percent": 3,
        "minSpots": 8
      }
    ],
    "groupDiscountPercent": 3,
    "id": "exp-3a7d5c58",
    "priceCOP": 190000,
    "imageUrl": "tribu-media://img_mxibbw5o_vdae1x",
    "featured": true,
    "title": "Volcán Imbabura",
    "slug": "imbabura-tu2"
  },
  {
    "dateISO": "2027-01-02",
    "meetingPoint": "Parque Rumipamba, Pasto · 07:00",
    "isPromo": false,
    "groupDiscountMinSpots": null,
    "availableSpots": 30,
    "ecosystem": "Cañón",
    "dateLabel": "02 Ene 2027",
    "groupDiscountTiers": [],
    "minorMaxAge": 17,
    "difficulty": "Baja",
    "mealEnabled": false,
    "municipality": "Nariño, Nariño",
    "mealOptions": [
      "Estándar",
      "Vegetariana",
      "Vegana"
    ],
    "subtitle": "Cascada Esperanza en Nariño",
    "minorDiscountPercent": 25,
    "includes": [
      "Líder de expedición local certificado",
      "Seguro de asistencia en ruta",
      "Aporte comunitario"
    ],
    "duration": "1 día · 8 horas",
    "itinerary": [
      {
        "time": "06:00",
        "activity": "Encuentro y salida hacia la ruta"
      },
      {
        "activity": "Cierre y regreso",
        "time": "14:00"
      }
    ],
    "guideName": "Cristian Paz",
    "departures": [
      {
        "id": "dep-new-1",
        "dateISO": "2027-01-02",
        "dateLabel": "02 Ene 2027",
        "totalSpots": 30,
        "availableSpots": 30
      }
    ],
    "groupDiscountPercent": 0,
    "mediaGallery": [
      {
        "kind": "social",
        "id": "media-mxibajw2-5qie",
        "url": "https://www.tiktok.com/@explorasinfronteras/video/7572952011394600200",
        "title": "Cascada la esperanza"
      }
    ],
    "totalSpots": 30,
    "altitudeMeters": 2500,
    "guideId": "guide-carmen",
    "description": "La salida a la Cascada La Esperanza ubicada en Nariño, con una caminata de aproximadamente 2 horas desde Genoy. Es un recorrido muy sencillo y apto para personas desde los 9 años en adelante.\n\nAl final del trayecto es necesario ingresar por un pequeño tramo del río para llegar a la cascada. No representa ningún peligro, únicamente deberán mojarse los pies. 💦\n\n✅ Recomendaciones:\n* Llevar alimentación tipo almuerzo.\n* Ropa de cambio (si desean ingresar a la cascada).\n* Toalla.\n* Botas de buen agarre o calzado adecuado para caminata.\n\n📍 Punto de encuentro: Rumipamba.\n🕖 Hora de salida: 7:00 a.m.\n\n💰 Aporte Acompañamiento: $20.000 adultos\n$15.000 niños\n✅ Importante:\nEnvía tu comprobante de pago junto con tu nombre para confirmar tu asistencia.\n\n🚐llevar para Transporte:\n* Ida: $2.800 por persona.\n* Regreso: $2.800 por persona.\n\n¡Los esperamos para disfrutar de una excelente experiencia en la naturaleza! 🌿🏞️",
    "id": "exp-8e752172",
    "priceCOP": 20000,
    "imageUrl": "tribu-media://img_mxia8824_90cubv",
    "featured": false,
    "title": "Cascada la Esperanza",
    "slug": "cascada-la-esperanza-ndx"
  },
  {
    "groupDiscountTiers": [],
    "meetingPoint": "Plaza de Nariño, Pasto · 06:00",
    "altitudeMeters": 5100,
    "dateISO": "2027-01-24",
    "guideName": "Cristian Paz",
    "itinerary": [
      {
        "activity": "Encuentro y salida hacia la ruta",
        "time": "06:00"
      },
      {
        "time": "14:00",
        "activity": "Cierre y regreso"
      }
    ],
    "totalSpots": 20,
    "departures": [
      {
        "id": "dep-new-1",
        "dateISO": "2027-01-24",
        "dateLabel": "24 Ene 2027",
        "totalSpots": 20,
        "availableSpots": 20
      }
    ],
    "isPromo": true,
    "difficulty": "Baja",
    "dateLabel": "24 Ene 2027",
    "availableSpots": 20,
    "ecosystem": "Volcán",
    "mealEnabled": false,
    "duration": "1 día · 8 horas",
    "includes": [
      "Líder de expedición local certificado",
      "Seguro de asistencia en ruta",
      "Aporte comunitario"
    ],
    "minorMaxAge": 17,
    "subtitle": "Ruta de ecoturismo comunitario en Nariño",
    "groupDiscountPercent": 0,
    "mealOptions": [
      "Estándar",
      "Vegetariana",
      "Vegana"
    ],
    "municipality": "Quito-Ecuador",
    "minorDiscountPercent": 0,
    "guideId": "guide-carmen",
    "description": "🌋 ¡CONQUISTA EL VOLCÁN COTOPAXI CON NARIÑO TRAVELS! \n💰 VALOR: PROMO ❤‍🔥\n• $270.000 desde Pasto\n✅ Importante:\nEnvía tu comprobante de pago junto con tu nombre para confirmar tu asistencia.\n✅ INCLUYE:\n• Transporte ida y regreso\n• Líderes de expedición autorizados\n• Desayuno y almuerzo\n• Ingresos autorizados\n• Asistencia médica\n• Registro fotográfico 📸\n🔥 ¡Llegó el día de la gran aventura! Vive la majestuosidad del Parque Nacional Cotopaxi en Ecuador. Un reto de altura para verdaderos aventureros. 💪\n📅 Fecha (cupos limitados)\n🗓️ 22 de Noviembre\n📍 PUNTOS DE ENCUENTRO (Cámara de comercio)\n• Pasto: 09:00 PM\n• Ipiales / Rumichaca: 11:45 PM (Puente Internacional de Rumichaca)\n🗺️ RUTA HACIA LAS NUBES\nAscenso progresivo explorando la biodiversidad andina:\n• Laguna de Limpio pungo (3.892 msnm) 🕊️\n• Refugio José Rivas (4.864 msnm) 🏠\n• Glaciares del Cotopaxi (5.100 msnm) ❄️\n⏱️ Caminata: 4 horas (ida y regreso)\n🎒 ¿QUÉ LLEVAR?\n✔️ Bloqueador solar y gafas oscuras (obligatorias)\n✔️ Ropa abrigada por capas (gorro, bufanda y guantes)\n✔️ Botas de montaña o de caucho (llevar doble media)\n✔️ Impermeable\n✔️ Muda completa de ropa (incluyendo zapatos)\n✔️ Bastón de trekking o apoyo\n✔️ Hidratación, snacks y bebida caliente ☕\n✔️ Dinero en dólares para gastos personales (Recuerdos) \n\n⚠️ RECOMENDACIONES\n• Puntualidad\n• Llevar cobija para el viaje, almohada de cuello\n• Excelente actitud 🙌\n\n❗ IMPORTANTE:\nNo hay devolución del dinero una vez realizada la reserva, debido a pagos anticipados en Ecuador.\n\n🔥 ¡Cupos limitados! Asegura el tuyo y vive esta experiencia única.",
    "groupDiscountMinSpots": null,
    "id": "exp-c44bf98e",
    "title": "Visita Nevado Cotopaxi",
    "featured": false,
    "slug": "visita-nevado-cotopaxi-3us",
    "imageUrl": "tribu-media://img_mxi1l5eg_xhzaix",
    "priceCOP": 270000
  },
  {
    "mealOptions": [
      "Estándar",
      "Vegetariana",
      "Vegana"
    ],
    "mealEnabled": false,
    "itinerary": [
      {
        "activity": "Encuentro Rumipamba",
        "time": "08:00AM"
      },
      {
        "time": "02:00PM",
        "activity": "Cierre"
      }
    ],
    "guideName": "Luis Guerrero",
    "minorMaxAge": 17,
    "meetingPoint": "Plaza de Nariño, Pasto · 06:00",
    "groupDiscountPercent": 13,
    "groupDiscountTiers": [
      {
        "percent": 13,
        "minSpots": 6
      },
      {
        "minSpots": 11,
        "percent": 19
      }
    ],
    "guideId": "guide-mateo",
    "minorDiscountPercent": 0,
    "groupDiscountMinSpots": 6,
    "description": "La actividad de Torrentismo es apta para personas desde los 9 años en adelante. No necesitas tener experiencia previa, ya que nosotros te brindaremos toda la capacitación necesaria antes de realizar el descenso, con instructor certificado.\n\n💦 *Descenso: Cascada de 50 metros en Genoy.*\n\n💰 *Valor: $100.000 por persona actividad.*\n\nLa promo de $150mil si bajas 2 cascadas diferentes 🤩\n\nLos videos y fotos que tomamos te los obsequiados 🧗🏻‍♀️🧗🏼‍♂️\n\n📹📸🏞️ Si desea video especial con la gopro de  su trayecto que vaya una persona \nalado suyo grabando tiene un valor de$30.000\n\n🚐 Transporte:\nCada participante debe cubrir su transporte en bus urbano (valor del pasaje $2.800 por trayecto), además de llevar hidratación y un refrigerio.\n\n✅ Importante:\nEnvía tu comprobante de pago junto con tu nombre para confirmar tu asistencia.\n\n📍 Punto de encuentro: Rumipamba\n🕗 Hora: 7:45 a.m. (salida 8:00 a.m.)\n\n🎒 Recomendaciones:\n* Llevar dinero para el bus\n* Zapatos con buen agarre\n* Ropa que se pueda mojar (de secado rápido y que cubra brazos y piernas)\n* Si quieres salir mejor en las fotos 📸 usa *colores vivos*\n* Llevar algo de comida\n* Ropa de cambio\n\n¡Anímate a vivir esta gran aventura! 😎🌿",
    "altitudeMeters": 2900,
    "municipality": "Pasto, Nariño",
    "totalSpots": 14,
    "isPromo": false,
    "departures": [
      {
        "id": "dep-new-1",
        "dateISO": "2027-01-17",
        "dateLabel": "17 Ene 2027",
        "totalSpots": 14,
        "availableSpots": 14
      }
    ],
    "ecosystem": "Cañón",
    "dateLabel": "17 Ene 2027",
    "mediaGallery": [
      {
        "title": "Cascada Castillo Loma",
        "url": "https://www.tiktok.com/@explorasinfronteras/video/7545568793620172037",
        "kind": "social",
        "id": "media-mxhztqsi-2pmc"
      }
    ],
    "subtitle": "Deporte Extremo",
    "duration": "1 día · 8 horas",
    "includes": [
      "Líder de expedición local",
      "Aquiler de equipos",
      "Instructor certificado"
    ],
    "difficulty": "Baja",
    "dateISO": "2027-01-17",
    "availableSpots": 14,
    "id": "exp-1e688b2c",
    "featured": true,
    "imageUrl": "tribu-media://img_mxhzq996_rmuhtl",
    "priceCOP": 100000,
    "slug": "torrentismo-nxh",
    "title": "Torrentismo"
  },
  {
    "itinerary": [
      {
        "activity": "Encuentro plaza de Nariño",
        "time": "07:00PM SABADO"
      },
      {
        "activity": "Desayuno",
        "time": "12:00AM"
      },
      {
        "time": "1:00AM DOMINGO",
        "activity": "Inicio de caminata"
      },
      {
        "activity": "4 a 5 horas hasta la cumbre",
        "time": "Tiempo estimado de caminata"
      },
      {
        "activity": "llegada a Cumbre",
        "time": "06:00AM"
      },
      {
        "activity": "Almuerzo",
        "time": "12:00PM"
      },
      {
        "activity": "Retorno",
        "time": "2:00PM"
      },
      {
        "activity": "Llegada a Pasto",
        "time": "6:00PM"
      }
    ],
    "guideName": "Luis Guerrero",
    "description": "🌋 *ASCENSO AL VOLCÁN CUMBAL*\n\nNARIÑO TRIBU\n🗂️ *RNT: 299665*\n🤝 Asesores en ventas: *JuandAventuras y Explora Sin Fronteras*\n\n🏔️ *Cumbre Chay:* 4.764 msnm\n\n💰 *Valor:* $150.000\n✅ Importante:\nEnvía tu comprobante de pago junto con tu nombre para confirmar tu asistencia.\n\n✅ *El tour incluye*\n\n🚍 Transporte ida y regreso\n🥞 Desayuno\n🍲 Almuerzo\n👨‍🦯 Líder de expedición\n⛑️ Primeros auxilios\n\n🕒 *Itinerario*\n\n📍 *Salida desde Pasto:* Sabado  7:00 pm plaza carnaval\n\n📍 *Llegada a Cumbal:*\n12:00 am – Desayuno\n\n🥾 *Inicio del ascenso:*\n1:00 am\n\n⏱️ *Tiempo estimado de caminata*\n• Subida: 5 horas\n• Bajada: 4 horas\n\n🍲 *Almuerzo:*\n2:00 pm en la cabaña\n\n📍 *Hora aproximada de llegada a Pasto:*\n6:00 pm\n\nEl valor total debe estar cancelado *5 días antes del evento* (puedes realizar abonos).\n\n⚠️ *Política de cancelación*\n\nSi no puedes asistir debes informar *mínimo con una semana de anticipación*.\nDespués de ese tiempo *no se realizan devoluciones*\n\n🌋 *Vive una experiencia única visitando la montaña más alta de Nariño.*",
    "altitudeMeters": 4764,
    "municipality": "Pasto, Nariño",
    "guideId": "guide-mateo",
    "minorMaxAge": 17,
    "mealEnabled": true,
    "mediaGallery": [
      {
        "id": "media-mxhz0uc1-fgkz",
        "kind": "social",
        "title": "Cumbre Cumbal",
        "url": "https://www.tiktok.com/@explorasinfronteras/video/7597490152105069832"
      }
    ],
    "mealOptions": [
      "TRUCHA",
      "POLLO",
      "CERDO",
      "VEGETARIONO"
    ],
    "difficulty": "Alta",
    "dateISO": "2027-01-10",
    "meetingPoint": "Plaza de Nariño, Pasto · 07:00 PM",
    "availableSpots": 30,
    "groupDiscountTiers": [
      {
        "minSpots": 8,
        "percent": 4
      },
      {
        "minSpots": 14,
        "percent": 7
      }
    ],
    "dateLabel": "10 Ene 2027",
    "minorDiscountPercent": 27,
    "ecosystem": "Volcán",
    "departures": [
      {
        "id": "dep-new-1",
        "dateISO": "2027-01-10",
        "dateLabel": "10 Ene 2027",
        "totalSpots": 30,
        "availableSpots": 30
      }
    ],
    "groupDiscountPercent": 4,
    "groupDiscountMinSpots": 8,
    "totalSpots": 30,
    "includes": [
      "Transporte ida y vuelta",
      "Desayuno",
      "Almuerzo",
      "Líder de expedición local",
      "Aporte comunitario"
    ],
    "duration": "1 día · 8 horas",
    "subtitle": "Ruta de alta montaña",
    "isPromo": false,
    "id": "exp-3a68b437",
    "priceCOP": 150000,
    "imageUrl": "tribu-media://img_mxhxk0n9_8pumni",
    "featured": true,
    "title": "Volcán Cumbal",
    "slug": "volcan-cumbal-q8w"
  }
];

export const SEED_PRODUCTS: Product[] = [];

export const SEED_GUIDES: Guide[] = [
  {
    "id": "guide-mateo",
    "name": "Luis Guerrero",
    "role": "Líder de Expedición de Ecoturismo y Torrentismo",
    "specialty": "Alta Montaña",
    "specialties": [
      "Alta Montaña",
      "Aviturismo",
      "Botánica de Páramo"
    ],
    "territory": "Pasto",
    "yearsExperience": 16,
    "languages": [
      "Español",
      "Inglés básico"
    ],
    "certifications": [
      "Registro Nacional de Turismo · Liderazgo de Expediciones",
      "Primeros Auxilios en Áreas Remotas"
    ],
    "bio": "Nacido en San Juan de Pasto, apasionado por la aventura y el ecoturismo.",
    "initials": "LG",
    "expeditionSlugs": [
      "travesia-laguna-la-cocha-corota"
    ]
  },
  {
    "id": "guide-valeria",
    "name": "Santiago Franco",
    "role": "Auxiliar Bilingüe",
    "specialty": "Aviturismo",
    "specialties": [
      "Aviturismo"
    ],
    "territory": "Pasto",
    "yearsExperience": 8,
    "languages": [
      "Español",
      "Inglés"
    ],
    "certifications": [
      "Liderazgo de Expediciones de Montaña Nivel II",
      "Gestión del Riesgo en Alta Montaña"
    ],
    "bio": "Aventurero bilingüe con experiencia en subir volcanes, nevados, torrentismo and others.",
    "initials": "SF",
    "expeditionSlugs": [
      "sendero-frailejones-galeras",
      "cumbre-laguna-verde-azufral"
    ]
  },
  {
    "id": "guide-jairo",
    "name": "Sara Melo",
    "role": "Asistente Turística",
    "specialty": "Fotografía y Cultura",
    "specialties": [
      "Fotografía y Cultura"
    ],
    "territory": "Pasto",
    "yearsExperience": 5,
    "languages": [
      "Español",
      "Inglés"
    ],
    "certifications": [
      "Especialista en Aviturismo Comunitario",
      "Monitoreo Biológico Participativo"
    ],
    "bio": "Tiene una mini cámara excelente, full HD, de Temu, graba en 4k, 5k y cualquier otro numero con K. Al contratarla debe incluirle hospedaje, desayuno, almuerzo, merienda, cena, transporte y videos con el Dron. Es muy temperamental, deben hablarle bonito, NO ESTRESARLA porque sino toma fotos mal. Posdata, duerme mucho. y mira debajo de los lentes. (No es que te este mirando mal)",
    "initials": "SM",
    "expeditionSlugs": [
      "inmersion-bosque-niebla-nambi"
    ]
  },
  {
    "id": "guide-carmen",
    "name": "Cristian Paz",
    "role": "Salvavidas de torrentismo",
    "specialty": "Saberes Ancestrales",
    "specialties": [
      "Saberes Ancestrales"
    ],
    "territory": "Pasto",
    "yearsExperience": 3,
    "languages": [
      "Español",
      "Francés"
    ],
    "certifications": [
      "Interpretación del Patrimonio Cultural",
      "Turismo Rural Sostenible"
    ],
    "bio": "Es buena persona, hay que hablarle suave. A veces es raro pero es chevere. No le den hongos.",
    "initials": "CP",
    "expeditionSlugs": [
      "ruta-terrazas-canon-guaitara"
    ]
  },
  {
    "id": "guide-3346884e",
    "name": "Juandaventuras",
    "role": "Líder de Expedición de Montaña",
    "specialty": "Alta Montaña",
    "specialties": [
      "Alta Montaña"
    ],
    "territory": "Pasto · Nariño",
    "yearsExperience": 6,
    "languages": [
      "Español"
    ],
    "certifications": [
      "Liderazgo Comunitario en Expediciones"
    ],
    "bio": "Pequeño ser humano con muy buen sentido del humor. Ha viajado mucho al parecer. Quiere ser el mejor influencer de montañas, siguelo en sus redes @juandaventuras nariño y otros.",
    "initials": "JU",
    "expeditionSlugs": []
  }
];

export const SEED_POSTS: CommunityPost[] = [];

export const SEED_REVIEWS: UserReview[] = [];

export const SEED_SITE_CONFIG: SiteConfig = {
  "brandName": "Nariño Tribu",
  "logoUrl": "tribu-media://img_mxibqzfo_pi3fvn",
  "adminWhatsapp": "+573162270717",
  "firstTripDiscountPercent": 10,
  "backgroundPreset": "custom",
  "customBgColor": "#0e1110",
  "backgroundMediaUrl": "tribu-media://img_mxic6hs8_llx7tx",
  "backgroundMediaType": "image",
  "backgroundOpacity": 0.25,
  "backgroundPattern": "churos-ancestrales",
  "backgroundPatternOpacity": 1,
  "audioTracks": [],
  "guideSpecialties": [
    "Alta Montaña",
    "Aviturismo",
    "Saberes Ancestrales",
    "Botánica de Páramo"
  ],
  "about": {
    "title": "Quiénes Somos",
    "subtitle": "Ecoturismo Ecuador Ipiales y Pasto, Nariño",
    "description": "Nuestra Tribu es una comunidad de caminantes que nos unimos por el amor y el respeto a nuestras montañas para vivir el ecoturismo en minga con la tierra. De la mano de anfitriones y guardianes locales, recorremos con responsabilidad reservas naturales, páramos, humedales  en el sur de Colombia, que cada paso proteja el territorio, honre nuestra cultura viva y fortalezca la economía de quienes lo habitan.",
    "rntNumber": "RNT 299665",
    "rntStatusLabel": "Registro Nacional de Turismo (RNT) · Configurable en Panel Administrador",
    "pastExcursions": []
  },
  "territory": {
    "eyebrow": "Iniciativa de Ecoturismo Comunitario · Pasto, Nariño — Colombia",
    "headline": "Territorio Nariño Tribu",
    "intro": "Detrás de cada paso en la montaña late una gran minga de trabajo digno. Cuando caminas con nosotros, no apoyas solo a una agencia: impulsas a las familias campesinas que custodian el territorio, a quienes cocinan con sabor de hogar, a los anfitriones de nuestras posadas, transportadores, líderes de expedición, logística, diseñadores y asesores que hacen posible cada ruta. Somos una red viva donde el turismo sostenible se convierte en sustento compartido para todo Nariño.",
    "manifestoTitle": "Una sola cadena de vida",
    "manifestoParagraphs": [
      "En el sur de Colombia convergen los Andes, el piedemonte costero y el nacimiento de la alta cuenca amazónica. Lo que sucede en los páramos y humedales de Nariño define el agua que recorre valles y selvas enteras.",
      "Nariño Tribu une tres planos que no pueden caminar separados: explorar el paisaje con rigor técnico, generar ingresos justos para las comunidades anfitrionas y proteger los ecosistemas frágiles.",
      "Cada recorrido es fruto del esfuerzo colectivo de nuestra gente. Somos una cadena humana que genera empleo digno en el sur. Al elegirnos haces que el turismo sostenible florezca en cada hogar de nuestra comunidad."
    ],
    "quote": "“El latir de nuestros volcanes nos guía, pero son las manos de nuestra gente las que mantienen viva la montaña.”",
    "actionLines": [
      {
        "index": "01.",
        "title": "Protección de paramos",
        "summary": "Conservación y educación ambiental en torno a los páramos, humedales y bosques altoandinos que abastecen de agua al sur de Colombia.",
        "points": [
          "Rutas de baja carga con cupos limitados en zonas de amortiguación",
          "Apoyo directo a reservas naturales privadas",
          "Ciencia comunitaria y monitoreo participativo de flora y avifauna",
          "El turismo en estas regiones permite que la economía mejore y detiene el comercio de factores de daño ambiental como el carboneo"
        ]
      },
      {
        "index": "02.",
        "title": "Economía campesina, café y artesanía de origen",
        "summary": "Alternativas económicas sostenibles que vinculan el ecoturismo con talleres fique, paja toquilla. caficultura agroecológica y apicultora.",
        "points": [
          "Comercio directo sin intermediarios en la Tienda de la Tribu"
        ]
      },
      {
        "index": "03.",
        "title": "Formación de acompañamiento",
        "summary": "Acompañamiento de  jóvenes de Nariño que lideran recorridos interpretativos, seguridad en montaña y hospitalidad rural.",
        "points": [
          "Capacitados en primeros auxilios en áreas remotas y senderismo responsable",
          "Intercambio de saberes entre montañistas, biólogos y comunidades locales",
          "Conocimiento compartido por nuestros mayores del territorio en nuestros 16 años de experiencia"
        ]
      },
      {
        "index": "04.",
        "title": "Cultura viva, memoria andina y encuentros",
        "summary": "El caminar como acto principal: un encuentro con el latir, donde nace el amor de la fotografía documental, la música  y el querer saber mas de nuestra región y nuestra diversidad.",
        "points": [
          "Crónicas abiertas en nuestro Feed Comunidad",
          "Respeto por las cosmovisión",
          "Encuentros libres de residuos y plásticos de un solo uso"
        ]
      },
      {
        "index": "05.",
        "title": "Alianzas académicas y salidas educativas",
        "summary": "Articulación con universidades, semilleros de investigación y colectivos ambientales para jornadas de campo documentadas.",
        "points": [
          "Prácticas de biología, geografía y sociología",
          "Acceso responsable a reservas comunitarias con consentimiento previo",
          "Divulgación abierta de aprendizajes en campo"
        ]
      }
    ],
    "donationTypes": [
      "Donación económica para conservación",
      "Apoyo a comunidades y líderes de expedición locales",
      "Donación de equipos o insumos de montaña",
      "Reforestación a páramos",
      "Patrocinio la Tribu",
      "Apoyo a lideres de expedición"
    ],
    "primaryCtaLabel": "Explorar pilares",
    "secondaryCtaLabel": "Formulario de donación",
    "manifestoEyebrow": "Planteamiento",
    "actionLinesEyebrow": "Propósito territorial",
    "actionLinesTitle": "Líneas de acción territorial",
    "ecosystemsEyebrow": "Geografía viva",
    "ecosystemsTitle": "De la alta montaña al piedemonte",
    "ecosystems": [
      {
        "title": "Páramos Sagrados del Sur",
        "locations": "La Cocha · Patascoy · Volcán Galeras · Azufral",
        "description": "Bosques altoandinos, lagunas glaciares y corredores de frailejones sobre los 2.700 a 4.070 metros donde se regula el ciclo hídrico regional."
      },
      {
        "title": "Bosque de niebla y cañones andinos",
        "locations": "Piedemonte Costero · Cañón del Guáitara · Sandoná · Consacá",
        "description": "Vertientes templadas y húmedas con altísima diversidad de aves endémicas, caficultura familiar bajo sombra y oficios artesanales ancestrales."
      }
    ],
    "principlesEyebrow": "Criterios de operación",
    "principlesTitle": "Cómo cuidamos cada ruta",
    "principles": [
      {
        "title": "Cuidado real",
        "body": "Cada expedición contamos con cupos limitados según el territorio para proteger el suelo  y garantizar una escucha real del entorno."
      },
      {
        "title": "Retribución territorial directa",
        "body": "La alimentación, el transporte rural, las entradas a reservas privadas y el acompañamiento se contratan directamente con habitantes de cada zona visitada."
      },
      {
        "title": "Transparencia comunitaria",
        "body": "Operamos como plataforma de ecoturismo comunitario en construcción abierta; cada acuerdo con organizaciones se formaliza con alcance y resultados claros."
      },
      {
        "title": "Cero residuos en montaña",
        "body": "Todo residuo generado durante la caminata regresa a la ciudad. Fomentamos el cuidado total de la montaña dejando siempre limpio nuestros espacio y sin extraer material de el."
      }
    ],
    "donationEyebrow": "Donaciones",
    "donationTitle": "Tu aporte es fundamental para nuestro equipo",
    "donationIntro": "Tu aporte impulsa directamente procesos de conservación, reservas comunitarias, reforestación, formación de líderes de expedición y proyectos sociales en Nariño.",
    "donationFormTitle": "Formulario de donación",
    "donationPaymentLabel": "Información de pago",
    "donationPaymentText": "Nequi, Daviplata o Llave al 3162270717",
    "donationPaymentCopyValue": "3162270717"
  }
};
