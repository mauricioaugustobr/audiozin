# AUDIOZIN

Corte, normalize e converta áudio **direto no navegador**. O arquivo nunca sai do seu computador: não tem upload, cadastro nem servidor.

## O que faz

- Abre MP3, WAV, M4A, OGG, OPUS, FLAC e o som de vídeos MP4/WebM (o que o seu navegador souber decodificar)
- Mostra a forma de onda: arraste para escolher o trecho, ou digite início e fim (`1:23,5`)
- **Aparar silêncio das pontas** com um clique
- Normaliza o pico em −1 dB, ganho extra de −12 a +12 dB, fade de entrada e saída
- Exporta em **MP3** (96 a 320 kbps) ou **WAV** 16 bits, em mono ou estéreo, 22,05 / 44,1 / 48 kHz
- Acessível por teclado: espaço toca/para, setas movem as alças (Shift = 1 s)

## Rodar localmente

```bash
npm run dev      # python3 -m http.server 8000
npm test         # testes do processamento (node:test)
```

É um site estático, sem build: `index.html`, `style.css`, `app.js`, `audio.js`, `mp3-worker.js` e `vendor/`. Publique a pasta em qualquer hospedagem estática (Cloudflare Pages, GitHub Pages, Netlify…).

## Como funciona

- Decodificação com a Web Audio API (`decodeAudioData`)
- Corte, mistura de canais, normalização e fades em `audio.js` (funções puras, testadas)
- Troca de taxa com `OfflineAudioContext`
- MP3 codificado num Web Worker com [lamejs](https://github.com/shijinyu/lamejs), para a página não travar

## Licença

Código do AUDIOZIN: MIT, veja [LICENSE](LICENSE).

`vendor/lamejs.js` é o lamejs (port em JavaScript do [LAME](https://lame.sourceforge.io)), distribuído sem alterações como arquivo separado sob a LGPL; veja [vendor/LAMEJS-LICENSE](vendor/LAMEJS-LICENSE).
