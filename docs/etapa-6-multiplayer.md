# Etapa 6 — Multiplayer autoritativo (Colyseus)

Dois jogadores disputam online. O **servidor é a autoridade**: roda a mesma `DuelSimulation` das etapas 2–4, recebe só
*intenções* dos clientes e publica o estado confirmado. O cliente exibe o que o servidor confirma (interpolado).

## Como jogar / testar

```
npm run dev:server            # ws://localhost:2567
npm run dev:client            # http://localhost:5173  → menu: offline (bot) ou online
npm run net:bot -- ws://localhost:2567 Bot 60   # segundo jogador headless (opcional)
```
URL direta: `?modo=online&nome=Ana&servidor=ws://host:2567` (ou `?modo=offline`). Duas abas em `?modo=online` formam a partida.

## Arquitetura

| Peça | Arquivo | Responsabilidade |
|---|---|---|
| Protocolo | `packages/shared/src/protocols/{index,messages}.ts` | eventos, envelope `{v,id,seq,tick,type,payload}`, validação, `RateLimiter` |
| Sessão autoritativa | `apps/server/src/services/MatchSession.ts` | fases, validação, física 60 Hz, eventos, snapshots (sem Colyseus: testável sem rede) |
| Sala | `apps/server/src/rooms/KiteMatchRoom.ts` | casca Colyseus: auth de versão, mensagens, `allowReconnection`, broadcast |
| Arena | `packages/game-core/src/match/arena.ts` | `createArenaDuel` / pontos de partida (servidor e cliente offline) |
| Cliente de rede | `apps/client/src/network/{NetClient,InputSender,interpolation,viewOfSnapshot}.ts` | conexão, envio de mudanças, buffer de interpolação, reconexão |
| Visão de desenho | `apps/client/src/rendering/views.ts` | o renderer/HUD leem `RenderKite` (simulação local **ou** snapshot) |

`DuelSimulation.forfeit(player)` foi adicionada (game-core): desistência = linha cortada no carretel → perde a rodada.

## Ciclo da partida

`waiting` → (2 jogadores `PLAYER_READY`) → `countdown` (3 s) → `running` (`MATCH_STARTED`) → `finished` (`MATCH_FINISHED`).
A física só avança em `running`. Cair da conexão no `countdown` volta a `waiting` e libera a vaga.

## Mensagens

Cliente → servidor (todas em envelope numerado): `PLAYER_READY`, `PLAYER_INPUT` (estado completo; sincronização a cada 1 s),
`PLAYER_STEERING` (mira, A/D, ajuste fino — ≤ 30 Hz), `PLAYER_REEL_IN` / `PLAYER_PAY_OUT` (só nas bordas),
`PLAYER_QUICK_PULL` (borda), `PLAYER_REQUEST_STATE`, `PLAYER_LEAVE`.
Servidor → cliente: `MATCH_CREATED` (vaga, nomes, semente do vento, fase; `slot = -1` = atualização geral),
`MATCH_STARTED`, `STATE_SNAPSHOT` (20 Hz), `WIND_UPDATED` (2 s), `LINE_CONTACT/DAMAGED/BROKEN`, `KITE_LOST`,
`PLAYER_ELIMINATED`, `MATCH_FINISHED`, `NETWORK_ERROR`. (`SCORE_UPDATED` fica para a Etapa 8: ainda não há pontuação.)

## Validação (anti-trapaça)

1. **Versão**: `onAuth` recusa `v ≠ PROTOCOL_VERSION`; cada envelope também é conferido.
2. **Lista branca**: só campos de intenção são lidos. `position`, `velocity`, `winner`… enviados pelo cliente são ignorados (teste).
3. **Mira**: números finitos, presos à caixa do mundo (`AIM_BOUNDS`); tipos errados → `NETWORK_ERROR`.
4. **Sequência**: `seq` deve crescer; repetidas/antigas são descartadas. Reconexão reinicia a numeração.
5. **Frequência**: token bucket por jogador (60 msg/s, rajada 40); acima de 120 violações → expulsão (`CLOSE_CODE_FLOOD = 4403`).
6. **Puxada rápida**: o servidor só gera um pulso; a recarga e o limite de intensidade vêm do controlador físico.
7. Cada jogador só altera a própria pipa/linha.

## Sincronização no cliente

* O servidor publica o estado da simulação a 20 Hz (`SNAPSHOT_EVERY_TICKS = 3`), arredondado ao milímetro.
* O cliente mantém um buffer e exibe o mundo **100 ms no passado** (`INTERPOLATION_DELAY_S`), interpolando posição, velocidade,
  quaternion (nlerp) e partículas da linha. Sem snapshot novo, mantém o último (não extrapola). Se o número de partículas da
  linha muda (recolher/soltar), usa o snapshot mais próximo.
* Relógio: o deslocamento servidor↔cliente usa filtro de mínimo + suavização (jitter vira atraso, não tremor).
* O vento é o mesmo campo: `WindEngine` determinístico com a semente enviada em `MATCH_CREATED`, avaliado com o tempo do snapshot.
* **Sem previsão local** nesta etapa (o servidor confirma tudo; o `ack` por jogador já vai no snapshot para uma previsão futura).

## Queda e reconexão

Queda não consentida durante a partida: comandos zerados, **a pipa continua simulada**, `connected=false` no snapshot e janela
de `RECONNECT_WINDOW_S = 20 s` (`allowReconnection`). O cliente tenta `client.reconnect(token)` a cada 1 s; ao voltar recebe
`MATCH_CREATED` + snapshot na mesma vaga. Janela expirada ou saída consentida → desistência (`forfeit`) e vitória do adversário.

## Testes (`tests/multiplayer`, 32 novos)

* `session.test.ts` (18): ciclo da partida, vagas, validação (versão, envelope, seq, limite de taxa, mira, campos proibidos),
  determinismo, snapshot, desistência, reconexão, `WIND_UPDATED`.
* `interpolation.test.ts` (10): interpolação, fora de ordem, jitter 80–130 ms sem saltos, linha com nº de partículas diferente,
  `InputSender` (só mudanças, 30 Hz, nada de posição).
* `room.integration.test.ts` (4): **servidor Colyseus real + clientes `colyseus.js` por WebSocket** — versão recusada, 2 jogadores,
  terceiro recusado, snapshots ≈ 20 Hz, comando só afeta o próprio jogador, trapaça ignorada, `NETWORK_ERROR`, vitória por
  desistência decidida pelo servidor, queda + reconexão na mesma vaga, `PLAYER_REQUEST_STATE`.

Verificação manual: navegador (Playwright/Chrome) jogando contra `net:bot` — partida em `running`, linhas/pipas/HUD vindos dos snapshots.

## Medições e limitações conhecidas

* Snapshot ≈ 2,8 KB no fio (msgpack) → ≈ 54 KB/s por jogador a 20 Hz. Para 8 jogadores será preciso quantizar/enviar deltas (Etapa 7).
* Latência: validada com jitter sintético (testes) e localhost; não foi testada com rede real nem perda de pacotes.
* O Vitest usa `pool: 'threads'` (o Colyseus carrega o monitor PM2 que usa `process.send`).
* Sem matchmaking além de `joinOrCreate` (a primeira sala com vaga); sem lobby, nomes únicos nem persistência.
* Regras de rodada continuam provisórias (perder a linha = perder a rodada); pontuação/regras completas na Etapa 8.
* Linhas não colidem com pipas nem cenário (herdado da Etapa 4/5).
