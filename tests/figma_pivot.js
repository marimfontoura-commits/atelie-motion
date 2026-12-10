// Simula o player de SVG do Figma: compõe a animação com o transform fixo do elemento
// e gira/escala em torno do canto superior esquerdo do conteúdo do grupo (como um grupo do Figma),
// não em torno da origem do SVG. Usa os limites da pose parada, como na importação.
() => {
  const NS = 'http://www.w3.org/2000/svg';
  const anims = [...document.querySelectorAll('animateTransform')];
  const parked = anims.map(a => [a, a.parentNode, a.nextSibling]);
  parked.forEach(([a]) => a.remove());
  const boxes = parked.map(([, g]) => g.getBBox());
  parked.forEach(([a, g], i) => {
    const b = boxes[i];
    const type = a.getAttribute('type');
    if (type === 'translate') { a.setAttribute('additive', 'sum'); g.insertBefore(a, g.firstChild); return; }
    const kids = [...g.childNodes];
    const pivot = document.createElementNS(NS, 'g'); pivot.setAttribute('transform', `translate(${b.x} ${b.y})`);
    const moving = document.createElementNS(NS, 'g');
    const back = document.createElementNS(NS, 'g'); back.setAttribute('transform', `translate(${-b.x} ${-b.y})`);
    back.append(...kids); a.setAttribute('additive', 'sum'); moving.append(a, back); pivot.append(moving); g.append(pivot);
  });
}
