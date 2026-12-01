# NEXUS AI 1.1 — Guía de instalación en Windows

## Qué incluye esta versión
- Chat conectado a Gemini API (requiere una clave propia).
- Modo de asistencia para programación e ideas de videojuegos.
- Laboratorio integrado para editar HTML, CSS y JavaScript.
- Vista previa aislada para probar proyectos web.
- Guardado local del código en el navegador.
- Descarga del proyecto como un archivo HTML.

## Requisitos
- Windows 10 u 11.
- Node.js 18 o superior.
- Visual Studio Code (recomendado).

## Instalación
1. Extraé el ZIP en una carpeta, por ejemplo `Documentos\\NEXUS_AI`.
2. Abrí esa carpeta en Visual Studio Code.
3. Abrí Terminal > Nuevo terminal.
4. Ejecutá `npm install`.
5. Copiá `.env.example` y pegá la copia en la misma carpeta con el nombre `.env`.
6. Creá una clave desde https://aistudio.google.com/app/apikey
7. Abrí `.env` y reemplazá `PEGAR_TU_CLAVE_AQUI` por tu clave.
8. Ejecutá `npm start`.
9. Abrí http://localhost:3000 en Chrome o Edge.

## Importante sobre la clave API
La clave va solamente en `.env`, nunca en archivos de `public/`, nunca en GitHub y nunca en capturas o mensajes. No compartas el archivo `.env`.

## Probar el laboratorio
1. En la barra lateral elegí “Laboratorio de código”.
2. Editá `index.html`, `styles.css` o `script.js`.
3. Presioná “Ejecutar vista previa”.
4. Presioná “Descargar HTML” para guardar una copia independiente.

La vista previa usa un iframe con sandbox y no tiene acceso a los archivos privados de tu computadora.

## Límites de esta versión
- La búsqueda web real todavía no está conectada.
- La generación de imágenes todavía no está conectada.
- La memoria de conversaciones entre sesiones todavía no está implementada.
- El laboratorio ejecuta proyectos web HTML/CSS/JS; no compila por sí solo proyectos Unity, Unreal o Godot.
- La cuota y disponibilidad de Gemini dependen de la cuenta y del modelo habilitado.
