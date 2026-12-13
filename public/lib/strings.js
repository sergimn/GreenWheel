// Every UI text, by locale. Only Catalan is written so far: any key missing in another locale falls
// back to Catalan (see i18n.js). To add a language, add an object under its code with the same keys.
// {name} placeholders are filled by t(key, { name: value }).

export const MESSAGES = {
  ca: {
    // index.html: top bar
    'top.language': 'Idioma',
    'top.session': 'Sessió',
    'top.history': 'Historial',
    'top.logout': 'Sortir',
    'top.version': 'Versió {version}',

    // index.html: login
    'login.title': 'Entra',
    'login.tabSms': 'Codi SMS',
    'login.tabPassword': 'Email i contrasenya',
    'login.country': 'País',
    'login.phone': 'Telèfon',
    'login.sendCode': 'Envia codi',
    'login.code': 'Codi rebut',
    'login.submit': 'Entra',
    'login.email': 'Email',
    'login.password': 'Contrasenya',
    'login.import': 'Importa una sessió',

    // login messages
    'login.sendFailed': "No s'ha pogut enviar el codi: {error}",
    'login.askCodeFirst': 'Primer demana el codi.',
    'login.codeFailed': 'Codi incorrecte o error: {error}',
    'login.failed': "No s'ha pogut entrar: {error}",
    'login.missingSecret': 'falta clientSecret a public/config.js',

    // index.html: booking form
    'trip.defaultHint':
      "Tria l'origen i, si vols, la destinació: escriu una adreça, fes clic al mapa o fes servir la teva ubicació.",
    'trip.origin': 'Origen',
    'trip.destination': 'Destinació',
    'trip.addressPlaceholder': 'Carrer, número, ciutat',
    'trip.search': 'Cerca',
    'trip.pickOnMap': 'Mapa',
    'trip.useLocation': '📍 Fes servir la meva ubicació',
    'trip.estimate': 'Veure preus',
    'trip.book': 'Reserva',
    'trip.cancel': 'Cancel·la la reserva',

    // the greeting at the top of the sidebar, from the profile
    'trip.greeting': 'Hola {name}',
    // map and address search
    'map.findingAddress': "Buscant l'adreça…",
    'map.pointChosen': 'Punt seleccionat. Pots arrossegar el marcador per ajustar-lo.',
    'map.pickOrigin': "Fes clic al mapa per triar l'origen. Esc per cancel·lar.",
    'map.pickDestination': 'Fes clic al mapa per triar la destinació. Esc per cancel·lar.',
    'map.tripLocked': 'Tens una reserva en curs. Cancel·la-la o espera que acabi per demanar-ne una altra.',
    'map.taxi': 'Taxi',
    'map.centerTaxi': 'Centra el taxi',
    'map.start': 'Inici',
    'map.end': 'Final',
    'search.searching': 'Cercant…',
    'search.noResults': 'Cap resultat. Prova amb una altra adreça o tria el punt al mapa.',
    'search.failed': 'Error de cerca: {error}',
    'locate.unsupported': 'Aquest navegador no pot donar la ubicació. Escriu l’adreça o tria-la al mapa.',
    'locate.searching': 'Buscant la teva ubicació…',
    'locate.denied': "Has denegat l'accés a la ubicació. Pots activar-lo a la configuració del navegador.",
    'locate.failed': "No s'ha pogut obtenir la ubicació. Torna-ho a provar o escriu l'adreça.",

    // estimate and booking
    'estimate.loading': 'Calculant…',
    'estimate.failed': "No s'han pogut obtenir preus: {error}",
    'estimate.none': 'Cap servei disponible per a aquest trajecte.',
    'service.fallbackTitle': 'Servei {id}',
    'service.capacity': '{people} persones · {luggage} maletes',
    'booking.addressesChanged': 'Les adreces han canviat. Torna a calcular els preus.',
    'booking.addressPending': "Encara estem buscant l'adreça. Torna-ho a provar en un moment.",
    'booking.sending': 'Enviant la reserva…',
    'booking.paymentNeeded': 'Cal confirmar el pagament: ',
    'booking.paymentLink': 'obre la pàgina de pagament 3DS2',
    'booking.created': 'Reserva creada ({id}).',
    'booking.createFailed': "No s'ha pogut crear la reserva: {error}",
    'booking.statusFailed': "No s'ha pogut consultar l'estat: {error}",
    'booking.updatedAgo': 'Actualitzat fa {age}',
    'age.seconds': '{n} s',
    'age.minutes': '{n} min',
    'booking.notFound': "No s'ha trobat la reserva en curs.",
    'booking.confirmCancel': 'Vols cancel·lar aquesta reserva?',
    'booking.cancelled': 'Reserva cancel·lada.',
    'booking.cancelFailed': "No s'ha pogut cancel·lar: {error}",
    'booking.alreadyActive': "Ja tens un taxi en curs. Segueix-lo o cancel·la'l abans de demanar-ne un altre.",

    // index.html: the popup Reserva opens before anything is booked (see lib/confirm.js)
    'confirm.title': 'Confirma la reserva',
    'confirm.intro': "Revisa què s'enviarà abans de demanar el taxi.",
    'confirm.close': 'Tanca',
    'confirm.restore': 'Restaura',
    'confirm.restoreOrigin': "Restaura el nom suggerit per a l'origen",
    'confirm.restoreDestination': 'Restaura el nom suggerit per a la destinació',
    'confirm.noDestination': 'Sense destinació: la diré al taxista',
    'confirm.noDestinationNote': 'Cap. La diràs al taxista quan pugis. El preu el marcarà el taxímetre.',
    'confirm.info': 'El taxista veurà aquests textos. Els punts del mapa no canvien.',
    'confirm.back': 'Tornar',
    'confirm.submit': 'Confirma i reserva',
    // the popup's texts that change
    'confirm.submitNoDestination': 'Reserva sense destinació',
    'confirm.mapPoint': 'Punt del mapa: {address}',
    'confirm.meterPrice': 'Al taxímetre',
    'confirm.cash': 'En efectiu al taxista',

    // active bookings (GET /booking/user/{id}/active), also those made by phone or in another app
    'active.ongoing': 'Tens un taxi en curs: {route} ({status})',
    'active.follow': 'Segueix-lo',

    // the booking being tracked
    'current.title': 'Reserva {id}',
    'current.bookedAt': 'Feta el {date}',
    'current.noDestination': 'sense destinació',
    'current.estimate': 'Preu estimat: {min} – {max} €',
    'current.operatorNote': 'Nota de la central (en fer la reserva)',

    // waiting for a taxi, and a search that found none (see lib/search.js)
    'wait.time': 'Temps de cerca: {time}',
    'wait.hint': 'Normalment triga uns 3 minuts. Et direm quan tinguis un taxi assignat.',
    'wait.hintLong': 'Està trigant més del normal. Seguim buscant; pots cancel·lar si ho prefereixes.',
    'noTaxi.detail': 'La reserva {id} es va cancel·lar després de {time} de cerca.',
    'noTaxi.detailNoTime': 'La reserva {id} es va cancel·lar sense cap taxi assignat.',
    'noTaxi.notCharged': 'Import: 0 €.',
    'noTaxi.retry': 'Torna-ho a provar',
    'noTaxi.serviceGone': "El servei que havies triat ja no està disponible. Tria'n un altre.",

    // alerts (Avisos button in the top bar; page title per trip phase)
    'top.alerts': 'Avisos',
    'alerts.offTitle': "Rep un avís quan s'assigni el taxi, quan sigui a la porta o si no se'n troba cap",
    'alerts.onTitle': 'Avisos activats. Prem per desactivar-los',
    'alerts.blockedTitle':
      "El navegador bloqueja els avisos d'aquesta pàgina. Pots permetre'ls a la configuració del navegador.",
    'alerts.unsupportedTitle': 'Aquest navegador no permet avisos',
    'alert.assigned': 'Taxi assignat',
    'alert.atDoor': 'El taxi és a la porta',
    'alert.noTaxi': "No s'ha assignat cap taxi",
    'title.searching': 'Cercant taxi',
    'title.locating': 'Taxi assignat',
    'title.approaching': 'Taxi en camí',
    'title.arriving': 'Taxi arribant',
    'title.atDoor': 'A la porta',
    'title.onBoard': 'A bord',
    'title.finished': 'Viatge acabat',
    'title.noTaxi': 'Cap taxi',

    // trip summary, when a trip finishes
    'summary.title': 'Viatge acabat',
    'summary.price': 'Preu final {price}',
    'summary.withinEstimate': "dins l'estimació {range}",
    'summary.aboveEstimate': "per sobre de l'estimació {range}",
    'summary.belowEstimate': "per sota de l'estimació {range}",
    'summary.cash': 'En efectiu al taxista',
    'summary.duration': '{duration} des que el taxi va arribar',
    'summary.booking': 'Reserva {id}',
    'summary.history': "Veure-la a l'historial",
    'summary.close': 'Tanca',
    // the assigned car and its approach (approach.js)
    'vehicle.title': 'El teu taxi',
    'vehicle.assignedAt': 'Assignat a les {time}',
    'vehicle.assignedAfter': '{wait} després de reservar',
    'approach.distance': 'A uns {distance}',
    'approach.age': 'Posició de fa ~{age}',
    'approach.ageAtLeast': 'Posició de fa {age} o més',
    'approach.ageNow': 'Posició actualitzada ara',

    // booking statuses (codes from the API, see STATUS in model.js)
    'status.0': 'Pendent',
    'status.0.5': 'Pagament pendent',
    'status.1': 'Integrat',
    'status.1.25': 'Acceptada',
    'status.1.5': 'Cercant taxi',
    'status.1.75': 'Esperant importació',
    'status.2': 'En camí',
    'status.3': 'Taxi a la porta',
    'status.4': 'Passatger a bord',
    'status.5': 'Finalitzat',
    'status.6': 'Cancel·lat',
    'status.55': 'Pagament cancel·lat',
    'status.unknown': 'Estat {code}',

    // live booking: what the passenger sees in each phase (see PHASE in trip.js)
    'phase.searching': 'Cercant un taxi',
    'phase.paymentPending': 'Pendent de confirmar el pagament',
    'phase.locating': 'Taxi assignat. Localitzant-lo…',
    'phase.approaching': 'El taxi és de camí',
    'phase.arriving': 'El taxi està arribant',
    'phase.atDoor': 'El taxi és a la porta',
    'phase.onBoard': 'Ets a bord',
    'phase.finished': 'Trajecte finalitzat',
    'phase.noTaxi': "No s'ha assignat cap taxi",
    'phase.cancelled': "La reserva s'ha cancel·lat",
    'phase.paymentCancelled': "El pagament s'ha cancel·lat",

    // index.html: steps of a live booking
    'steps.label': 'Progrés de la reserva',
    'steps.searching': 'Cercant',
    'steps.assigned': 'Assignat',
    'steps.atDoor': 'A la porta',
    'steps.onBoard': 'A bord',
    'steps.finished': 'Finalitzat',

    // payment methods (see PAYMENT in model.js)
    'payment.0': 'Efectiu',
    'payment.1': 'Targeta',
    'payment.2': 'Empresa',
    'payment.3': 'Efectiu i empresa',
    'payment.4': 'TPV',

    // index.html: history
    'history.back': '← Tornar',
    'history.title': 'Historial de reserves',
    'history.pick': "Tria una reserva per veure'n els detalls.",

    // history messages
    'history.loading': 'Carregant…',
    'history.empty': 'No tens reserves.',
    'history.failed': "No s'ha pogut carregar l'historial: {error}",
    'history.detailFailed': "No s'han pogut carregar els detalls: {error}",
    'history.legendBoth': 'Línia verda: recorregut GPS real · discontínua: ruta prevista',
    'history.legendGps': 'Línia verda: recorregut GPS real',
    'history.legendPlanned': 'Línia discontínua: ruta prevista',
    'detail.id': 'Reserva',
    'detail.date': 'Data',
    'detail.status': 'Estat',
    'detail.service': 'Servei',
    'detail.origin': 'Origen',
    'detail.destination': 'Destinació',
    'detail.estimatedPrice': 'Preu estimat',
    'detail.finalPrice': 'Preu final',
    'detail.estimatedDistance': 'Distància estimada',
    'detail.estimatedDuration': 'Durada estimada',
    'detail.realDistance': 'Distància real',
    'detail.realDuration': 'Durada des que el taxi va arribar',
    'detail.vehicle': 'Vehicle',
    'detail.payment': 'Pagament',
    'detail.assigned': 'Assignada',
    'detail.finished': 'Finalitzada',
    'detail.cancelled': 'Cancel·lada',
    'detail.operatorNote': 'Nota de la central',

    // index.html: session token
    'token.back': '← Tornar',
    'token.title': 'Sessió',
    'token.warningTitle': 'Atenció:',
    'token.warningBody':
      "aquest token és com una contrasenya. Qui el tingui pot entrar al teu compte, veure les teves reserves i cancel·lar-les. No el comparteixis, no l'enviïs per correu ni per xat, i no el guardis en un ordinador compartit.",
    'token.export': 'Exporta',
    'token.reveal': 'Mostra el token',
    'token.copy': 'Copia',
    'token.hide': 'Amaga',
    'token.import': 'Importa',
    'token.importHint': "Enganxa una sessió exportada. Substituirà la sessió actual d'aquest navegador.",
    'token.importSubmit': 'Importa i entra',

    // token messages
    'token.copied': 'Sessió copiada al porta-retalls.',
    'token.copyFailed': "No s'ha pogut copiar: selecciona el text manualment.",
    'token.invalidJson': 'El text no és JSON vàlid.',
    'token.missingFields': 'Falta access_token o userId.',
  },
};
