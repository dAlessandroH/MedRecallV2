# MedSimulator

Plataforma personal de estudio para medicina: **repaso espaciado (FSRS)**, **modo Recall** (escribes tu respuesta antes de ver las opciones), **flashcards**, **simulacros** con tiempo, planificación por fecha de examen y estadísticas. Integra lo que hacía MedRecall.

Todo funciona en el dispositivo: sin servidor, sin cuentas y sin internet una vez abierta (se puede instalar en el iPad: Safari → Compartir → *Agregar a inicio*).

## Formatos de importación

Todo entre comillas dobles. Se importa desde **Materias** (archivo, `.zip` o pegando el texto).

**Opción múltiple**

```
"pregunta","opcion_a","opcion_b","opcion_c","opcion_d","respuesta","categoria","explicacion"
```

- `respuesta`: letra (`a`–`d`). También acepta número (`1`–`4`) o el texto exacto de la opción.
- `categoria`: `Tema - Subtema` (p. ej. `Respiratoria - Espirometría`).

**Flashcards**

```
"pregunta","respuesta"
```

(`categoria` es opcional.)

**Imágenes (opcional)**: agrega las columnas `imagen` (se muestra con la pregunta) y/o `imagen_explicacion` (aparece al revelar la respuesta) con el nombre del archivo. Importa un `.zip` o una carpeta con el CSV y las imágenes:

```
fisio-respiratoria.zip
├── preguntas.csv
└── imagenes/
    ├── espirometria.png
    └── curva-disociacion.jpg
```

Las imágenes se reducen y comprimen al importar. Reimportar el mismo archivo actualiza las preguntas sin perder el progreso ni las imágenes que ya tenían.

- El nombre no tiene que ser idéntico: se ignoran acentos, mayúsculas, espacios/guiones y la extensión.
- También se reconocen columnas como `image`, `foto` o `Imagen de la pregunta`.
- Si el CSV no menciona una imagen, al importar eliges a qué pregunta va (si el archivo se llama `3.png`, se propone la pregunta 3).
- Si importaste solo el CSV, después puedes elegir solo las imágenes: se agregan a las preguntas que las esperaban.
- **Exportar** una materia con imágenes genera un `.zip` que se puede volver a importar.

Antes de importar, la app avisa de: temas con más de 12 preguntas, respuestas correctas notablemente más largas que las demás, preguntas cerradas ("¿qué opción…?") y repetidas.

## Pomodoro

El temporizador está siempre a la vista (barra lateral en computadora y iPad, arriba a la derecha en pantallas pequeñas) y sigue corriendo al cambiar de sección o recargar la página. Al tocarlo se abren los controles, las duraciones (25/5, 50/10, 90/20 o a tu gusto), el sonido y las notificaciones. Cuenta los pomodoros completados por día.

Con el iPad bloqueado o la app cerrada no puede sonar; al volver, el pomodoro terminado queda contado y la app te lo dice.

## Migración desde MedRecall

Si MedRecall V2 se usó en el mismo navegador (mismo sitio `dalessandroh.github.io`), Inicio ofrece traer los mazos con su progreso. También se puede desde **Ajustes → Traer desde MedRecall** con un respaldo `.json` de MedRecall.

## Uso local

```bash
npm install
npm run dev
```

Abre http://localhost:5180

## Publicar en GitHub Pages

Cada `push` a `main` publica automáticamente (GitHub Actions) en `https://<usuario>.github.io/<repositorio>/`.

## Respaldo

**Ajustes → Descargar respaldo** genera un `.json` con preguntas, progreso, exámenes, simulacros, pomodoros **e imágenes**. Restáuralo en otro dispositivo para pasar tus datos.
