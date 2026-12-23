<div align="center">

# VibeTogether

**Escucha Spotify sincronizado con tus amigos, como una Jam, pero gratis para todos.**

[**Descargar**](https://github.com/proskilah/vibe-together/blob/main/vibeTogether.js) · [Avisar de un fallo](https://github.com/proskilah/vibe-together/issues/new/choose) · [English](README.md)

![Panel de VibeTogether](preview.png)

</div>

Una persona crea una sesión y comparte un código de 6 caracteres. Los demás lo escriben y oyen la misma canción a la vez, en Spotify de escritorio con [Spicetify](https://spicetify.app). Sin Premium, sin cuentas y sin montar ningún servidor.

Está vibecodeada, de ahí el nombre.

## Qué hace

- **Todo sincronizado:** canción, posición, reproducir y pausar.
- **Todos pueden controlar** la música, o solo el anfitrión si él quiere.
- **Cola compartida:** clic derecho en una canción → *Añadir a VibeTogether*.
- **Reacciones:** manda ❤️ 🔥 😂 👏 😭 y las ven todos.
- **Si el anfitrión se va,** sigue otra persona con el mismo código. Si se cierra Spotify, puedes volver a la sesión con un clic.
- **No bloquea anuncios:** si te toca uno, los demás siguen y tú te pones al día al terminar.

## Instalar

1. Abre [`vibeTogether.js`](https://github.com/proskilah/vibe-together/blob/main/vibeTogether.js), pulsa el botón de descarga (arriba a la derecha del archivo) y ponlo en la carpeta `Extensions` de Spicetify (`%appdata%\spicetify\Extensions` en Windows, `~/.config/spicetify/Extensions` en macOS y Linux).
2. Ejecuta:
   ```bash
   spicetify config extensions vibeTogether.js
   spicetify apply
   ```

También está en el Marketplace. Si no la encuentras, ordena por *Última actualización* o baja hasta que se cargue toda la lista antes de buscar.

## Actualizar

Si la instalaste desde el Marketplace, reinicia Spotify y ya tienes la última versión. No hay botón de actualizar: se carga la más nueva cada vez que abres Spotify, y VibeTogether te avisa cuando ha cambiado.

Si la instalaste a mano, vuelve a descargar el archivo, sustituye el anterior y ejecuta `spicetify apply`.

La versión que tienes sale abajo en el panel. Para avisarte de versiones nuevas, VibeTogether consulta este repositorio al abrir Spotify y cada 6 horas.

## Usar

1. Pulsa el icono de VibeTogether arriba en Spotify.
2. **Crea una sesión** y comparte el código, o escribe el de un amigo y pulsa **Unirse**.
3. Pon música como siempre.

Todos necesitan Spotify de escritorio con VibeTogether 2 o posterior.

## Ten en cuenta

- Cada uno reproduce la canción desde su propia cuenta de Spotify.
- Al ser P2P, quienes están en una sesión pueden ver la IP de los demás. Comparte el código solo con gente de confianza.
- Si tu red bloquea el P2P, los mensajes van cifrados por servidores públicos gratuitos.
- Depende de servicios gratuitos que alguna vez pueden caerse.

Más detalles técnicos en el [README en inglés](README.md#how-it-connects). Interfaz basada en [CoListen](https://github.com/Sermyyy/CoListen), de Sermyyy (MIT). Licencia [MIT](LICENSE.md).
