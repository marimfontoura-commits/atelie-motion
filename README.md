# Ateliê Motion v2

Editor de animação em camadas, no navegador, que exporta um SVG animado no tamanho exato do canvas.
Site estático: tudo fica em `dist/` (sem build). O Netlify publica `dist` direto (`netlify.toml`).

## Como funciona
1. **Importe** imagens (botão, `Ctrl+I` ou arrastando para a janela). Cada uma vira uma camada.
2. Cada camada tem uma faixa com três etapas: **Entrada · Principal · Saída**. Clique numa etapa e a biblioteca daquela etapa abre no painel da direita.
3. **Exporte** em **SVG animado** (leve, para sites) ou **vídeo MP4** (para redes e apresentações). Os dois saem no tamanho do canvas.

## Timeline
- Clique numa etapa para escolher efeitos. Dá para ativar vários ao mesmo tempo; os que não combinam com os escolhidos (mexem na mesma propriedade) ficam esmaecidos com um ✕.
- Arraste a borda direita de uma etapa para mudar a duração. Arraste o meio para atrasar a camada inteira no tempo.
- **Principal** tem "Repetir": ×2 toca o movimento duas vezes e a saída vai para depois.
- Um único campo **Duração** na barra: sem seleção é a duração total (acompanha a camada mais longa); com uma etapa selecionada, é a duração dela.
- Cada efeito tem uma mini-prévia animada na biblioteca. Ao ativar um efeito, a prévia toca aquela etapa.

## Camadas e canvas
- Mover, escalar e girar direto na prévia, com guias de centro. Posição, escala, rotação e opacidade no painel.
- Reordenar arrastando na timeline, ocultar, renomear (duplo clique), trocar imagem mantendo os efeitos.
- **Canvas**: botão acima da prévia abre um modal com formatos prontos, "igual à imagem", largura × altura e fundo.

## Dimensões (o bug da v1)
A v1 exportava sempre 960 × 600 e encaixava o objeto a 56% desse quadro, e SVGs como `width="96" viewBox="0 0 960 960"` eram lidos como 960 px.
- O primeiro arquivo define o tamanho do canvas (se você ainda não escolheu um).
- Cada camada entra em 100% do tamanho do arquivo; só é reduzida se não couber, com aviso.
- SVG: `width`/`height` (px, pt, mm, cm, in) têm prioridade sobre o viewBox.

## Outros
- Modal de boas-vindas na primeira visita (com "Não mostrar de novo"); o `?` reabre.
- Desfazer/refazer, autosave no navegador e Projeto › Salvar cópia / Abrir (`.atelie.json`). Projetos da versão anterior são convertidos ao abrir.
- Atalhos: Espaço, `Ctrl+Z`, `Ctrl+Shift+Z`, `Ctrl+D`, Delete, setas, `,` `.`, `Ctrl+E`.

## Exportação
**MP4**: gerado no próprio navegador com WebCodecs (H.264, 30 fps) e um muxer MP4 mínimo, sem servidor nem bibliotecas. Como MP4 não tem transparência, fundo transparente vira branco. O vídeo pede medidas pares e no máximo 4096 px no lado maior; o editor ajusta e avisa. Funciona em Chrome, Edge e Safari recentes.

**SVG**: Um `<g>` por camada com `animateTransform` (translate, rotate, scale) e `animate` (opacity). Canais constantes viram atributos estáticos e os quadros são simplificados. IDs de SVGs vetoriais recebem prefixo por camada.
