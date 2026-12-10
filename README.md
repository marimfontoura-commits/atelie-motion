# Ateliê Motion v2

Editor de animação em camadas, no navegador, que exporta SVG animado, MP4 e GIF no tamanho do canvas.
Site estático: tudo fica em `dist/` (sem build). O Netlify publica `dist` direto (`netlify.toml`).

## Como funciona
1. **Importe** imagens (botão, `Ctrl+I` ou arrastando para a janela). Cada uma vira uma camada.
2. Cada camada tem uma faixa com três etapas: **Entrada · Principal · Saída**. Clique numa etapa e a biblioteca daquela etapa abre no painel da direita.
3. **Exporte** em **SVG animado** (leve, para sites), **vídeo MP4** (redes e apresentações) ou **GIF** (chats e e-mails). Todos saem no tamanho do canvas, com a arte em 100%.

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
- SVG: `width`/`height` (px, pt, mm, cm, in) têm prioridade sobre o viewBox, e o `preserveAspectRatio` é respeitado na exportação.
- Bitmaps são normalizados ao importar: o tipo é lido pelo conteúdo (um JPEG ou WebP salvo como `.png` vira um PNG/JPEG de verdade), WebP/GIF viram PNG, e fotos de celular têm a rotação EXIF aplicada. Assim o Figma e outros programas mostram igual ao navegador. Projetos salvos antes disso são corrigidos ao abrir.
- SVGs com `<style>` (Illustrator) têm as regras copiadas para os elementos e continuam vetoriais na exportação.

## Outros
- Modal de boas-vindas na primeira visita (com "Não mostrar de novo"); o `?` reabre.
- Desfazer/refazer, autosave no navegador e Projeto › Salvar cópia / Abrir (`.atelie.json`). Projetos da versão anterior são convertidos ao abrir.
- Atalhos: Espaço, `Ctrl+Z`, `Ctrl+Shift+Z`, `Ctrl+D`, Delete, setas, `,` `.`, `Ctrl+E`.

## Exportação
Todos os formatos usam a mesma pose calculada pela prévia. O MP4 e o GIF desenham os quadros com o mesmo código.

**Teste de paridade**: a cena de teste (PNG movido, escalado e girado no canvas, foto com EXIF, SVG em pt, SVG com proporção diferente do viewBox, SVG com `<style>`, JPEG com extensão `.png`, PNG maior que o canvas, canvas redimensionado depois da edição) fica com menos de 0,7% de pixels diferentes entre a prévia e cada exportação, só nas bordas suavizadas.

**GIF**: 25 fps, paleta de até 255 cores (median cut) calculada sobre a animação inteira, LZW próprio. Com fundo, só a área que muda é gravada em cada quadro. Fundo transparente é mantido, mas o GIF não tem transparência parcial, então as bordas ficam sem suavização. Respeita o Loop. Até 2000 px no lado maior.

**MP4**: gerado no próprio navegador com WebCodecs (H.264, 30 fps) e um muxer MP4 mínimo, sem servidor nem bibliotecas. Como MP4 não tem transparência, fundo transparente vira branco. O H.264 só aceita medidas pares e no máximo 4096 px no lado maior: num canvas ímpar o vídeo ganha 1 px, a arte fica em 100% e a sobra leva a cor de fundo. O editor avisa. Funciona em Chrome, Edge e Safari recentes.

**SVG**: a pose de repouso de cada camada fica escrita no arquivo e a animação grava só a variação em relação a ela (`additive="sum"`). Assim o SVG parado (Figma, Illustrator), os navegadores e o player de SVG do Figma, que compõe a animação com o transform fixo, mostram o mesmo resultado. A arte de cada camada começa no canto (0, 0) do seu grupo e a âncora no centro vem da animação de posição: assim tanto quem gira/escala em torno da origem do SVG (navegadores) quanto quem usa o canto do grupo (player do Figma) mostram o objeto ancorado no centro. Bitmaps vão com no máximo 2× o maior tamanho em que aparecem na animação. Um `<g>` por camada com `animateTransform` (translate, rotate, scale) e `animate` (opacity). Canais constantes viram atributos estáticos e os quadros são simplificados. IDs de SVGs vetoriais recebem prefixo por camada.
