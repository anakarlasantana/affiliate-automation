# Desenho -- FEAT-027 (fonte e posicao do titulo/preco)

## O defeito medido

```
codigo aponta ....... /usr/share/fonts/truetype/dejavu/DejaVuSans-Bold.ttf
na VPS .............. NAO EXISTE
fc-match "DejaVu Sans:bold" -> LiberationMono-Bold.ttf   (monoespacada!)
```

E o template real tem uma **fita rosa** em `y=1305-1315` (medido pixel a pixel no
`story-base.png`):

```
y=1280  azul (0,15,40)        inicio da faixa azul
y=1305  rosa (239,172,170)    <-- fita
y=1315  rosa (237,174,171)    <-- fita
y=1330  azul (5,26,52)        abaixo da fita
y=1650  azul                  fim da faixa azul
y=1660  amarelo (254,225,3)    faixa do CTA
```

O titulo em `y=1310` caia EXATAMENTE sobre a fita rosa.

## Fluxo da correcao

```
config.js           fonteStory = FONTE_STORY || fallback
      |
layout.js           verificarFonte(caminho)
      |                existe? -> usa
      |                faltou? -> avisa UMA vez + usa fallback
      |
montarArgsComTemplate(fonte)
      |
story.json          titulo/preco/precoDe com os valores medidos
```

## Auto-fit (o que resolve nomes grandes)

```
chars <= 66   -> 2 linhas 42px   titulo y=1330  preco y=1460  De y=1590
chars 67..99  -> 3 linhas 36px   titulo y=1325  preco y=1470  De y=1600
chars >= 100  -> 3 linhas 32px + reticencias (caso extremo)
```

Os titulos reais do acervo vao ate 85 chars. Com 2 linhas/42px cada linha cabia 33 chars e o nome
virava `"Geladeira Panasonic Duplex Frost" / "Free..."` — o cliente nao sabia o que comprava.

## Contrato

| Funcao | Forma |
| :--- | :--- |
| `verificarFonte(caminho)` | `{ ok, caminho, motivo }` — nunca lanca |
| `escolherLayoutDoTitulo(titulo, layout)` | `{ tamanho, linhas, y, precoY, deY }` |

## Decisoes e por ques

- **Fonte no `.env`, nao no codigo.** A VPS pode ter a fonte em outro caminho; trocar sem deploy.
- **Fallback declarado, nao implicito.** O `fc-match` escolher sozinho foi o que produziu a fonte
  monoespacada por semanas sem ninguem notar.
- **Auto-fit por comprimento, nao por medicao real.** Medir a fonte exigiria renderizar duas vezes;
  a estimativa de `0,55 x tamanho` por caractere ja existe em `truncarTitulo` e e estavel.
- **y=1330 e nao 1310.** Descer 20px tira o texto da fita rosa (medido).
- **Validacao local como CA.** Sem isso o layout so seria visto pelo cliente final.

## Riscos

| Risco | Mitigacao |
| :--- | :--- |
| Montserrat ausente na VPS | `verificarFonte` avisa e usa fallback; tarefa T-7 instala |
| Auto-fit errar o corte | CA-4 roda com os 3 titulos reais mais longos do acervo |
| Fonte variavel (wght) nao renderizar o peso | usar os arquivos estaticos SemiBold/Black |
