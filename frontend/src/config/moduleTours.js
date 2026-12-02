// Steps of each module page's guided tour, in order. `target` is the page's data-tour mark; steps
// whose mark is not on screen are skipped. The copy explains how to read the page, never what to do
// about health (no clinical instructions).
// on every module page: the bar on top jumps between modules
const BAR = { target: 'modules', title: 'Tus módulos', text: 'Cambia de módulo desde aquí sin volver al inicio.' };
// on every module page: Genomin, on screen on every page and size
const GENOMIN = [
  { target: 'genomin', title: '¿Te queda alguna duda?', text: 'Pregúntale a Genomin: te ayuda a entender lo que ves en esta página.' },
];
const HELP = { target: 'help', title: '¿Lo olvidaste?', text: 'Vuelve a ver este recorrido cuando quieras desde aquí.' };

export const MODULE_TOURS = {
  // the helix dashboard (it has no module bar)
  dashboard: [
    // the helix fills the screen: a centred card first; Genomin's lines float over its right half
    { target: null, title: 'Tu ADN', text: 'La hélice del fondo es tu ADN en 5 tramos: cada color es un módulo de tus resultados. Toca un tramo para elegirlo.' },
    { target: 'modules', unless: 'module-go', title: 'Tus módulos', text: 'Los mismos módulos en lista. Selecciona uno para ver su resumen.' },
    // the phone: the list fills the screen, so only the centred module's way in is marked
    { target: 'module-go', title: 'Tus módulos', text: 'Desliza la lista para cambiar de módulo. Toca el del centro para entrar a sus resultados.' },
    { target: 'enter', title: 'Entra al módulo', text: 'Entra para ver los resultados completos. Dentro de cada módulo, la barra de arriba te deja saltar a otro sin volver aquí.' },
    { target: 'genomin-zone', side: 'left', align: 'center', title: 'Genomin te comenta', text: 'De vez en cuando Genomin aparece sobre la hélice y te comenta un dato de tus resultados. Es informativo: no es un diagnóstico.' },
    // the phone: Genomin's lines come out of the Genomin at the foot of the screen, so the step points at him
    { target: 'genomin', unless: 'genomin-zone', title: 'Genomin te comenta', text: 'De vez en cuando Genomin te comenta un dato de tus resultados en un globo sobre él. Es informativo: no es un diagnóstico.' },
    { target: 'genomin', title: 'Pregúntale a Genomin', text: '¿Una duda más compleja? Escríbele a Genomin y te ayuda a entender tus resultados.' },
    { target: 'account', title: 'Tu cuenta', text: 'En Mi cuenta están tus datos y el informe PDF con tus cinco módulos. La descarga se habilita cuando tus resultados estén publicados.' },
    HELP,
  ],
  global_ancestry: [
    { target: 'map', title: 'Tu mapa', text: 'Los continentes en color son de donde viene parte de tu ADN; los claros, donde no registramos ancestría.' },
    { target: 'panel', title: 'Tus poblaciones', text: 'Toca un continente para ver sus poblaciones y cuánto aporta cada una.' },
    // the phone: the continent deck under the globe; its legend sits inside the globe the map step shows
    { target: 'deck', title: 'Tus continentes', text: 'Desliza para ver cada continente y toca su tarjeta para verlo en el mapa. Toca un país para abrir su detalle, con las pestañas «Resumen», «Comparación» y «Curiosidad».' },
    { target: 'legend', unless: 'deck', title: 'Los colores', text: 'Qué significa cada color del mapa. Cambia cuando abres un continente.' },
    BAR,
    ...GENOMIN,
    HELP,
  ],
  pharmacogenetics: [
    { target: 'groups', title: 'Tus grupos', text: 'Tus medicamentos agrupados según cómo los procesa tu cuerpo. Toca un grupo para filtrar la tabla.' },
    { target: 'search', title: 'Buscar', text: 'Busca un medicamento por su nombre.' },
    { target: 'table', title: 'Tus medicamentos', text: 'Abre un medicamento para ver qué genes explican el resultado.' },
    BAR,
    ...GENOMIN,
    HELP,
  ],
  traits: [
    { target: 'chart', title: 'Tus rasgos', text: 'Tus rasgos repartidos por categoría: cada color es una categoría y su tamaño, cuántos rasgos tiene.' },
    { target: 'categories', title: 'Las categorías', text: 'Elige una categoría para ver sus rasgos.' },
    // inside an open category
    { target: 'trait', title: 'Un rasgo', text: 'Tu resultado y cómo se reparte entre las personas: tu barra va en color, marcada con «Tú».' },
    BAR,
    ...GENOMIN,
    HELP,
  ],
  polygenic_risk: [
    { target: 'intro', title: 'Cómo se calcula', text: 'Para cada condición sumamos muchas variantes pequeñas y vemos dónde quedas frente al promedio.' },
    { target: 'condition', title: 'Una condición', text: 'Cada condición muestra cuántas de cada 100 personas quedan por debajo de ti y lo que este número no mide. Toca otra para abrirla.' },
    BAR,
    ...GENOMIN,
    HELP,
  ],
  monogenic_risk: [
    { target: 'questions', title: 'Las preguntas', text: 'Cada gen responde una pregunta según cómo se hereda y cuántas copias tienes alteradas. Elige una.' },
    { target: 'genes', title: 'Tus genes', text: 'Los genes de esa pregunta. Abre uno para ver lo que encontramos.' },
    { target: 'empty', title: 'Sin variantes', text: 'No encontramos variantes patogénicas en los genes que revisamos.' },
    BAR,
    ...GENOMIN,
    HELP,
  ],
};
