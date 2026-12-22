/* Biblioteca de gimnasio: ejercicios, grupos, avisos para la espalda, siluetas y rutinas. Sin acceso a la pantalla. */
(function (root) {
'use strict';
const G = { V: 1 };

G.GROUPS = [
  ['core', 'Core'], ['gluteo', 'Glúteo mayor'], ['gmedio', 'Glúteo medio y aductores'], ['cuad', 'Cuádriceps'], ['isquio', 'Isquiotibiales'],
  ['gemelo', 'Gemelos y tobillo'], ['espalda', 'Espalda alta y postura'], ['superior', 'Tren superior'], ['movil', 'Movilidad y estiramientos'], ['potencia', 'Potencia']
];

/* [id, nombre, grupo, cuánto, técnica, aviso ('' si no hay), silueta, búsqueda en YouTube, minutos aproximados] */
const L = [
  ['curlup', 'Curl-up modificado (McGill)', 'core', '3 × 5-6, aguantando 8-10 s', 'Boca arriba, una rodilla flexionada y la otra pierna estirada, manos bajo la zona lumbar. Levanta un poco la cabeza y los hombros como un bloque, sin doblar el cuello ni aplanar la espalda.', '', 'curlup', 'curl up mcgill técnica'],
  ['lateral', 'Plancha lateral', 'core', '3 × 20-30 s por lado', 'Antebrazo bajo el hombro, cuerpo en línea recta de la cabeza a los pies. De rodillas si notas la espalda.', '', 'side', 'plancha lateral técnica correcta'],
  ['birddog', 'Bird dog', 'core', '3 × 6 por lado, 8 s cada una', 'A cuatro patas. Estira brazo y pierna contrarios sin que la cadera gire ni la lumbar se hunda.', '', 'quad', 'bird dog ejercicio técnica'],
  ['deadbug', 'Dead bug', 'core', '3 × 8 por lado', 'Boca arriba, la zona lumbar estable contra el suelo. Baja brazo y pierna contrarios despacio. Recorrido corto al principio.', '', 'deadbug', 'dead bug ejercicio técnica'],
  ['pallof', 'Press Pallof en polea', 'core', '3 × 10 por lado', 'De lado a la polea, estira los brazos al frente y resiste el giro. El tronco no se mueve.', '', 'pallof', 'press pallof técnica'],
  ['plancha', 'Plancha frontal', 'core', '3 × 20-40 s', 'Sobre los antebrazos, glúteo apretado y la cadera sin hundirse ni subir.', '', 'plank', 'plancha abdominal técnica correcta'],
  ['crunch', 'Crunch y abdominales clásicos', 'core', '2 × 12', 'Si lo haces, recorrido corto y sin tirar del cuello.', 'Flexiona la columna una y otra vez, justo lo que peor lleva una hernia lumbar. Mejor el curl-up de McGill.', 'crunch', 'crunch abdominal técnica'],
  ['ruso', 'Giro ruso con peso', 'core', '2 × 10 por lado', 'Sentado, pies en el suelo y sin peso si lo haces.', 'Combina columna flexionada, giro y carga. Mejor el press Pallof.', 'twist', 'russian twist técnica'],
  ['puente', 'Puente de glúteo', 'gluteo', '3 × 10', 'Sube con el glúteo, sin arquear la espalda. Aguanta 2 s arriba.', '', 'bridge', 'puente de glúteo técnica'],
  ['puente1', 'Puente a una pierna', 'gluteo', '3 × 8 por pierna', 'La cadera sube recta, sin caer hacia el lado de la pierna levantada.', '', 'bridge1', 'puente de glúteo a una pierna'],
  ['hipthrust', 'Hip thrust apoyado en banco', 'gluteo', '3 × 10, carga moderada', 'La parte alta de la espalda en el banco, barbilla hacia el pecho. Sube hasta alinear tronco y muslos, sin arquear la lumbar.', '', 'hipthrust', 'hip thrust técnica correcta'],
  ['patada', 'Patada de glúteo en polea', 'gluteo', '3 × 12 por pierna', 'Tobillera en la polea baja. Lleva la pierna atrás sin arquear la espalda.', '', 'kick', 'patada de glúteo en polea'],
  ['copen', 'Plancha Copenhague', 'gmedio', '3 × 15-25 s por lado', 'De lado, antebrazo en el suelo y la rodilla de la pierna de arriba sobre un banco. Eleva la cadera en línea recta. Empieza con la rodilla y tiempos cortos: da muchas agujetas las primeras semanas.', '', 'copen', 'plancha copenhague corta técnica'],
  ['aducpel', 'Aducción isométrica con pelota', 'gmedio', '3 × 10, aguantando 5 s', 'Boca arriba con las rodillas flexionadas. Aprieta una pelota o un cojín entre las rodillas.', '', 'ball', 'aducción isométrica pelota rodillas'],
  ['abduc', 'Abducción de cadera tumbado de lado', 'gmedio', '3 × 12-15 por lado', 'Pierna de abajo flexionada, la de arriba estirada. Súbela 30-40 cm sin que la cadera gire hacia atrás.', '', 'abd', 'abducción de cadera tumbado técnica'],
  ['monster', 'Marcha lateral con banda', 'gmedio', '3 × 10 pasos a cada lado', 'Minibanda sobre las rodillas, media sentadilla y espalda neutra. Que las rodillas no se metan hacia dentro.', '', 'monster', 'monster walk banda técnica'],
  ['maqabd', 'Máquina de abductores y aductores', 'gmedio', '2 × 15 de cada una', 'Espalda apoyada en el respaldo, movimiento lento y sin rebotes.', '', 'seatabd', 'máquina abductores aductores técnica'],
  ['bulgara', 'Sentadilla búlgara con mancuernas', 'cuad', '3 × 8 por pierna', 'Pie de atrás en un banco, mancuernas en las manos y tronco erguido. Sin barra en la espalda.', '', 'split', 'sentadilla búlgara mancuernas técnica'],
  ['goblet', 'Sentadilla goblet ligera', 'cuad', '3 × 10', 'Peso ligero pegado al pecho, espalda neutra. Baja solo hasta donde no se redondee la lumbar.', '', 'goblet', 'sentadilla goblet técnica'],
  ['stepup', 'Subida al cajón controlada', 'cuad', '3 × 10 por pierna', 'Sube empujando solo con la pierna de arriba y baja en 3 s. La rodilla alineada con el segundo dedo del pie.', '', 'step', 'subidas a cajón step up técnica'],
  ['wallsit', 'Sentadilla isométrica en pared', 'cuad', '3 × 30-45 s', 'Espalda entera apoyada en la pared, rodillas a unos 90°. Puedes apretar una pelota entre las rodillas.', '', 'wall', 'wall sit sentadilla isométrica pared'],
  ['extcuad', 'Extensión de cuádriceps en máquina', 'cuad', '3 × 12', 'Espalda apoyada, sube controlando y baja despacio.', '', 'legext', 'extensión de cuádriceps máquina técnica'],
  ['prensa', 'Prensa de piernas', 'cuad', '3 × 10, dejando 3 en la recámara', 'Recorrido corto.', 'Si bajas demasiado, la pelvis se despega del respaldo y la lumbar se redondea con carga. Recorrido corto y peso moderado.', 'press', 'prensa de piernas técnica correcta'],
  ['sentbarra', 'Sentadilla con barra a la espalda', 'cuad', '3 × 6-8', 'Si la haces, poco peso y técnica perfecta.', 'La barra carga directamente sobre la columna. Mejor la búlgara o la goblet.', 'squatbar', 'sentadilla con barra técnica'],
  ['femoral', 'Curl femoral tumbado', 'isquio', '3 × 10', 'Cadera pegada al banco, sube y baja controlando. Para si tira hacia la pierna.', '', 'curl', 'curl femoral tumbado técnica'],
  ['fitball', 'Curl femoral con fitball', 'isquio', '3 × 10', 'Boca arriba, talones sobre el balón y cadera arriba. Acerca el balón sin que la cadera baje.', '', 'fitball', 'curl femoral fitball técnica'],
  ['nordico', 'Nórdico (avanzado)', 'isquio', '3 × 4-6', 'De rodillas con los tobillos sujetos. Déjate caer muy despacio con el cuerpo recto y frena con las manos.', '', 'nordic', 'nordic hamstring curl técnica'],
  ['rumano', 'Peso muerto rumano ligero', 'isquio', '3 × 8', 'Poco peso, rodillas algo flexionadas y la espalda siempre neutra.', 'Inclinarse con peso carga la zona lumbar. Solo con poco peso y espalda neutra, o cámbialo por el curl femoral.', 'hinge', 'peso muerto rumano técnica'],
  ['pmuerto', 'Peso muerto convencional y buenos días', 'isquio', '3 × 5', 'Evítalo o hazlo solo supervisado.', 'Mucha carga sobre la columna inclinada. No lo recomiendo con una hernia L5-S1.', 'deadlift', 'peso muerto convencional técnica'],
  ['talsent', 'Elevación de talones sentado', 'gemelo', '3 × 15', 'Puntas sobre un escalón, peso sobre las rodillas. Sube del todo y baja despacio.', '', 'calfseat', 'elevación de talones sentado sóleo'],
  ['talon1', 'Elevación de talón a una pierna', 'gemelo', '3 × 12 por pierna', 'Apóyate en la pared para el equilibrio. Sube en 1 s y baja en 3 s.', '', 'calf1', 'elevación de talón a una pierna'],
  ['talcarga', 'Elevación de talones con peso en los hombros', 'gemelo', '3 × 12', 'Mejor la versión sentado o a una pierna.', 'El peso sobre los hombros comprime la columna. Hazlo sentado o a una pierna.', 'calfbar', 'elevación de talones con barra'],
  ['remopolea', 'Remo en polea sentado', 'espalda', '3 × 10', 'Tronco erguido y quieto; tira con los codos pegados, sin echarte atrás.', '', 'row', 'remo en polea sentado técnica'],
  ['remo', 'Remo con mancuerna y pecho apoyado', 'espalda', '3 × 10', 'Pecho en un banco inclinado: la lumbar descansa. Tira llevando el codo hacia la cadera.', '', 'chestrow', 'remo con pecho apoyado banco inclinado'],
  ['facepull', 'Face pull', 'espalda', '3 × 12', 'Polea a la altura de la cara. Tira hacia la frente abriendo los codos. Muy bueno para la postura en la bici.', '', 'facepull', 'face pull técnica'],
  ['jalon', 'Jalón al pecho', 'espalda', '3 × 10', 'Baja la barra al pecho sin echarte hacia atrás.', '', 'latpull', 'jalón al pecho técnica correcta'],
  ['remobarra', 'Remo con barra inclinado', 'espalda', '3 × 8', 'Mejor con el pecho apoyado.', 'Mantener el tronco inclinado con la barra carga mucho la lumbar. Usa el remo con pecho apoyado.', 'bentrow', 'remo con barra técnica'],
  ['hiper', 'Hiperextensiones y superman', 'espalda', '2 × 10', 'Solo si te los ha pautado el fisio.', 'Arquear la espalda con fuerza puede molestar con una hernia. Mejor bird dog.', 'superman', 'superman ejercicio lumbar'],
  ['flexiones', 'Flexiones', 'superior', '3 × 8-12', 'Cuerpo en línea recta, sin hundir la cadera. Con las rodillas apoyadas si hace falta.', '', 'pushup', 'flexiones técnica correcta'],
  ['pressbanco', 'Press con mancuernas en banco', 'superior', '3 × 10', 'Pies en el suelo y la espalda apoyada, sin arquear mucho.', '', 'bench', 'press banca mancuernas técnica'],
  ['renegade', 'Plancha con remo', 'superior', '3 × 6 por lado', 'En plancha alta con los pies separados. Rema sin que la cadera gire.', '', 'plankrow', 'renegade row técnica'],
  ['presshombro', 'Press de hombro sentado con respaldo', 'superior', '3 × 10', 'Espalda apegada al respaldo; sube las mancuernas sin arquear.', '', 'shpress', 'press de hombro sentado mancuernas'],
  ['bici', 'Calentar en bici o elíptica', 'movil', '8 min suave', 'Sin prisa, hasta notar el cuerpo caliente.', '', 'bike', 'calentamiento antes de gimnasio'],
  ['catcamel', 'Cat-camel suave', 'movil', '1 × 8, al empezar', 'A cuatro patas, redondea y arquea la espalda despacio y sin forzar, solo para moverla.', '', 'cat', 'cat camel mcgill'],
  ['piramidal', 'Estiramiento del piramidal (figura 4)', 'movil', '2 × 30-45 s por lado', 'Boca arriba, cruza el tobillo sobre la rodilla contraria y acerca la pierna al pecho. Sin dolor.', '', 'fig4', 'estiramiento piramidal figura 4 tumbado'],
  ['flexor', 'Flexor de cadera en estocada de rodillas', 'movil', '2 × 30 s por lado', 'Rodilla de atrás en el suelo, aprieta el glúteo y lleva la cadera adelante sin arquear la espalda.', '', 'lunge', 'estiramiento flexor de cadera de rodillas'],
  ['isquiocinta', 'Isquios con cinta tumbado', 'movil', '2 × 30 s por pierna', 'Boca arriba, sube la pierna estirada con una cinta en el pie. La otra pierna estirada en el suelo.', '', 'strap', 'estiramiento isquiotibiales con cinta tumbado'],
  ['ciatico', 'Movilización del nervio ciático', 'movil', '2 × 10', 'Solo con pauta del fisio.', 'Según la hernia, ayuda o irrita el nervio. Hazlo solo si te lo ha pautado tu fisio.', 'slump', 'movilización neural ciático'],
  ['mckenzie', 'Extensiones tipo McKenzie', 'movil', '1 × 10', 'Solo con pauta del fisio.', 'A unas hernias les van bien y a otras les molestan. Solo si te lo ha pautado tu fisio.', 'mckenzie', 'extensión mckenzie tumbado'],
  ['swing', 'Kettlebell swing', 'potencia', '3 × 12', 'El movimiento sale de la cadera, no de la espalda. Peso ligero.', 'Movimiento rápido con la espalda inclinada. Solo si dominas la técnica y la espalda está bien.', 'swing', 'kettlebell swing técnica correcta'],
  ['cajon', 'Saltos al cajón', 'potencia', '3 × 5', 'Cajón bajo. Aterriza suave y bájate andando, sin saltar hacia abajo.', 'El impacto llega a la columna. Bájate siempre andando y para si molesta.', 'boxjump', 'saltos al cajón técnica']
];
G.L = L.map(x => ({ id: x[0], n: x[1], g: x[2], dose: x[3], tec: x[4], warn: x[5], pose: x[6], q: x[7] }));
G.byId = Object.fromEntries(G.L.map(x => [x.id, x]));

/* rutinas ya montadas */
G.ROUTINES = [
  ['core', 'Core y espalda', ['bici', 'catcamel', 'curlup', 'lateral', 'birddog', 'deadbug', 'pallof', 'facepull']],
  ['piernas', 'Piernas para subir', ['bici', 'puente', 'bulgara', 'stepup', 'wallsit', 'femoral', 'talsent', 'lateral']],
  ['cadera', 'Prevención de cadera', ['bici', 'copen', 'aducpel', 'abduc', 'monster', 'stepup', 'piramidal']]
];

/* minutos aproximados de un ejercicio */
G.min = e => { if (!e) return 0; if (e.id === 'bici') return 8; const m = /(\d+)\s*×/.exec(e.dose || ''), s = m ? +m[1] : 3; return Math.max(2, Math.round(s * (/(lado|pierna)/.test(e.dose || '') ? 1.6 : 1.1))); };

/* vídeo: el enlace propio o una búsqueda en YouTube */
G.video = (e, own) => own || 'https://www.youtube.com/results?search_query=' + encodeURIComponent(e.q || e.n);
G.okUrl = u => { try { const x = new URL(u); return x.protocol === 'https:' && u.length <= 400; } catch (e) { return false; } };

/* ---------- siluetas ----------
   j: articulaciones (h cabeza, n hombros, p cadera, k/f rodilla y pie, K/F la otra pierna, e/w codo y mano, E/W el otro brazo)
   x: material (r rectángulo, c círculo, l línea, a goma, d mancuerna, f círculo relleno) */
const P = {
  curlup: ['h20,52 n28,58 p60,60 k76,60 f95,61 K72,47 F84,63 e40,62 w52,62', ''],
  crunch: ['h27,44 n33,52 p58,60 k72,45 f86,63 e25,46 w22,40', ''],
  side: ['h24,39 n32,45 p65,53 k85,58 f104,62 e31,62 w43,62 E46,41 W60,47', ''],
  plank: ['h21,45 n30,48 p66,52 k86,56 f104,62 e30,62 w42,62', ''],
  quad: ['h21,36 n30,40 p64,40 k64,62 f82,62 K84,38 F104,36 e30,52 w30,62 E16,37 W3,35', ''],
  cat: ['h22,46 n30,42 p64,40 k64,62 f82,62 e30,52 w30,62', 'q30,42,47,28,64,40'],
  deadbug: ['h16,57 n24,60 p58,60 k60,44 f75,44 K77,55 F95,58 e26,48 w26,35 E14,54 W3,58', ''],
  pallof: ['h55,11 n55,18 p55,38 k53,51 f50,63 K58,51 F61,63 e64,26 w75,26', 'r99,4,6,60 l75,26,99,26'],
  twist: ['h31,32 n36,40 p50,60 k66,46 f82,52 e46,47 w57,52', 'f59,52,4'],
  bridge: ['h16,57 n24,60 p56,46 k74,40 f82,63 e36,62 w48,62', ''],
  bridge1: ['h16,57 n24,60 p56,46 k74,40 f82,63 K72,37 F92,29 e36,62 w48,62', ''],
  hipthrust: ['h17,37 n26,42 p58,44 k76,44 f80,63 e36,40 w50,40', 'r3,44,27,20 f58,40,5'],
  kick: ['h63,12 n61,19 p57,38 k57,51 f57,63 K45,47 F33,55 e70,27 w79,30', 'r81,4,6,60 l84,58,33,55'],
  copen: ['h24,39 n32,45 p62,49 k78,56 f92,60 K84,44 F102,44 e31,62 w43,62 E46,41 W58,46', 'r84,45,30,19'],
  ball: ['h16,57 n24,60 p58,60 k74,42 f88,63 e36,62 w48,62', 'c78,43,5'],
  abd: ['h14,55 n22,58 p58,58 k76,61 f92,62 K79,50 F99,42 e40,53 w54,53', ''],
  monster: ['h60,13 n60,20 p60,39 k50,50 f46,63 K70,50 F74,63 e50,29 w55,38 E70,29 W65,38', 'a50,50,70,50'],
  seatabd: ['h44,12 n44,19 p46,40 k64,40 f64,62 e52,30 w58,40', 'r38,40,28,6 r34,14,6,32 r66,33,4,12'],
  split: ['h57,12 n56,19 p54,40 k70,50 f70,63 K44,57 F28,44 e57,29 w57,40', 'r3,44,27,20 d57,42'],
  goblet: ['h58,19 n56,26 p44,46 k62,48 f58,63 e62,37 w64,31', 'c67,31,4'],
  step: ['h56,8 n56,15 p56,35 k70,37 f74,46 K54,50 F50,63 e56,26 w56,35', 'r64,46,32,18'],
  wall: ['h25,14 n25,21 p25,44 k45,44 f45,63 e31,31 w37,39', 'l20,0,20,64'],
  legext: ['h34,10 n34,17 p36,38 k56,38 f77,33 e40,28 w46,38', 'r30,38,26,6 r26,12,6,32 c77,36,3'],
  press: ['h14,36 n22,42 p40,56 k64,34 f88,32 e32,50 w40,58', 'l84,18,98,44 l8,40,30,58'],
  squatbar: ['h58,13 n56,20 p44,42 k62,46 f58,63 e48,24 w52,20', 'c56,20,6'],
  curl: ['h14,39 n22,42 p56,42 k78,42 f88,24 e19,51 w26,57', 'r10,46,80,6 c88,27,3'],
  fitball: ['h14,57 n22,60 p52,50 k72,40 f82,42 e34,62 w46,62', 'c88,51,12'],
  nordic: ['h67,30 n60,34 p40,47 k24,62 f8,62 e62,44 w70,52', 'r2,56,12,6'],
  hinge: ['h78,26 n72,30 p46,32 k50,48 f48,63 e70,42 w68,52', 'c68,54,6'],
  deadlift: ['h72,29 n66,34 p42,40 k58,46 f50,63 e64,46 w62,55', 'c62,57,6'],
  calfseat: ['h28,8 n28,15 p32,36 k52,36 f55,57 e36,26 w44,32', 'r20,36,40,6 r48,58,16,6 r45,30,14,4'],
  calf1: ['h56,7 n56,14 p56,34 k56,47 f58,57 K52,47 F45,51 e66,23 w88,26', 'r46,58,26,6 l90,0,90,64'],
  calfbar: ['h60,9 n60,16 p60,36 k60,49 f60,58', 'r50,59,22,5 c60,15,6'],
  row: ['h34,14 n34,21 p34,44 k56,36 f80,52 e22,32 w42,32', 'r20,44,24,6 l84,40,84,64 r96,4,6,60 l42,32,96,40'],
  chestrow: ['h78,20 n70,26 p40,46 k28,52 f18,63 e68,40 w68,52', 'l20,62,72,24 d68,53'],
  facepull: ['h54,11 n54,18 p54,38 k54,51 f52,63 K56,51 F58,63 e44,18 w58,13', 'r99,4,6,60 l58,13,99,10'],
  latpull: ['h50,13 n50,20 p48,40 k66,40 f66,62 e40,14 w42,5 E60,14 W58,5', 'r36,40,26,6 l30,5,70,5 l50,5,50,0 r60,33,10,4'],
  bentrow: ['h80,22 n74,26 p46,30 k54,46 f50,63 e72,40 w70,50', 'c70,52,6'],
  superman: ['h14,51 n22,56 p58,60 k78,60 f98,53 e10,50 w2,45', ''],
  pushup: ['h20,36 n28,40 p66,50 k86,56 f104,63 e28,52 w28,63', ''],
  bench: ['h26,38 n34,40 p66,40 k84,48 f84,63 e36,28 w36,18', 'r20,44,70,6 d36,16'],
  plankrow: ['h20,36 n28,40 p66,50 k86,56 f104,63 e28,52 w28,62 E38,34 W36,46', 'd28,62 d36,47'],
  shpress: ['h40,10 n40,17 p42,40 k60,40 f62,63 e32,14 w36,3 E50,14 W46,3', 'r34,40,24,6 r30,12,6,32 d36,3 d46,3'],
  bike: ['h82,15 n76,21 p52,30 k64,40 f62,55 K57,44 F53,57 e83,30 w89,36', 'c35,52,12 c88,52,12 l35,52,52,32 l52,32,62,52 l62,52,35,52 l52,32,86,32 l86,32,88,52 l86,32,90,26'],
  fig4: ['h14,57 n22,60 p56,60 k70,44 f84,56 K64,40 F80,41 e38,52 w60,44', ''],
  lunge: ['h54,15 n54,22 p54,44 k72,48 f74,63 K46,63 F28,63 e60,32 w68,44', ''],
  strap: ['h14,57 n22,60 p56,60 k66,42 f76,24 K76,61 F96,62 e32,50 w44,44', 'a44,44,76,24'],
  slump: ['h45,18 n40,23 p36,40 k56,40 f76,36 e32,30 w30,38', 'r30,40,26,6'],
  mckenzie: ['h27,33 n32,40 p62,60 k82,61 f102,62 e36,52 w34,62', ''],
  swing: ['h76,26 n70,30 p46,32 k52,46 f50,63 e62,42 w56,50', 'c54,55,4'],
  boxjump: ['h44,10 n44,17 p44,36 k56,38 f52,50 e36,26 w30,34', 'r70,36,30,28']
};
const pt = s => s.split(',').map(Number);
G.svg = (pose, size) => {
  const d = P[pose] || P.plank, j = {};
  d[0].split(' ').forEach(t => { j[t[0]] = pt(t.slice(1)); });
  const L2 = (a, b) => j[a] && j[b] ? `<line x1="${j[a][0]}" y1="${j[a][1]}" x2="${j[b][0]}" y2="${j[b][1]}"/>` : '';
  const props = (d[1] || '').split(' ').filter(Boolean).map(t => { const c = t[0], v = pt(t.slice(1));
    if (c === 'r') return `<rect x="${v[0]}" y="${v[1]}" width="${v[2]}" height="${v[3]}" rx="1.5"/>`;
    if (c === 'c') return `<circle cx="${v[0]}" cy="${v[1]}" r="${v[2]}"/>`;
    if (c === 'f') return `<circle cx="${v[0]}" cy="${v[1]}" r="${v[2]}" class="gfi"/>`;
    if (c === 'l') return `<line x1="${v[0]}" y1="${v[1]}" x2="${v[2]}" y2="${v[3]}"/>`;
    if (c === 'a') return `<line x1="${v[0]}" y1="${v[1]}" x2="${v[2]}" y2="${v[3]}" stroke-dasharray="3 2"/>`;
    if (c === 'q') return `<path d="M${v[0]} ${v[1]} Q${v[2]} ${v[3]} ${v[4]} ${v[5]}" class="gb"/>`;
    if (c === 'd') return `<rect x="${v[0] - 5}" y="${v[1] - 2}" width="10" height="4" rx="1" class="gfi"/>`;
    return ''; }).join('');
  const body = d[1] && d[1].includes('q') ? '' : L2('n', 'p');
  return `<svg class="gsil" viewBox="0 0 120 66" width="${size || 120}" height="${Math.round((size || 120) * 0.55)}" aria-hidden="true"><line x1="0" y1="64" x2="120" y2="64" class="gfl"/><g class="gp">${props}</g><g class="gm">${body}${L2('n', 'e')}${L2('e', 'w')}${L2('n', 'E')}${L2('E', 'W')}${L2('p', 'k')}${L2('k', 'f')}${L2('p', 'K')}${L2('K', 'F')}${j.h ? `<circle cx="${j.h[0]}" cy="${j.h[1]}" r="5"/>` : ''}</g></svg>`;
};
G.POSES = Object.keys(P);

root.GymLib = G;
if (typeof module !== 'undefined') module.exports = G;
})(typeof window !== 'undefined' ? window : globalThis);
