# PROMPT MESTRE — PROJETO LINHA DE VENTO
## Desenvolvimento de um jogo multiplayer de pipas com física realista

Você será o desenvolvedor principal responsável por arquitetar e implementar o projeto **Linha de Vento**, um jogo multiplayer de soltar pipas com perspectiva isométrica, estética pixel art moderna e sistema de combate baseado em física realista.

Não desenvolva um jogo genérico de pipas. O principal diferencial deste projeto será a simulação física das pipas e, principalmente, das linhas, incluindo tensão, curvatura, elasticidade, atrito, cruzamentos e rompimento.

O projeto deverá ser desenvolvido com arquitetura modular, código organizado, possibilidade de expansão e funcionamento em navegadores.

---

# 1. VISÃO GERAL DO JOGO

**Nome:** Linha de Vento.

**Gênero:** Multiplayer competitivo de pipas.

**Plataforma inicial:** Navegador de computador.

**Perspectiva:** Isométrica 2.5D.

**Representação física:** Mundo tridimensional simplificado, com altura real das pipas.

**Estilo gráfico:** Pixel art moderno, com contornos definidos, cores fortes e cenário detalhado.

**Combate:** Física realista, com desgaste progressivo e rompimento das linhas.

**Multiplayer:** Servidor autoritativo, com partidas em tempo real.

O jogo deverá permitir que vários jogadores soltem pipas simultaneamente no mesmo cenário, disputem combates, cruzem suas linhas e tentem romper as linhas adversárias.

O jogador deverá controlar a pipa por comandos de direção e administrar o recolhimento e a soltura da linha.

O resultado do combate deverá depender de habilidade, posicionamento, comportamento do vento, tensão, atrito e características físicas dos equipamentos.

# 2. DECISÕES DE DESIGN OBRIGATÓRIAS

Estas decisões já estão definidas e não devem ser alteradas durante a implementação sem autorização.

### Câmera
- Perspectiva isométrica.
- Câmera fixa no mundo.
- Não acompanhar automaticamente o personagem ou a pipa.
- A câmera deverá mostrar a arena como um todo.
- Permitir ajuste de escala visual apenas se necessário, sem alterar a física.
- Adaptar a projeção ao tamanho da tela.

### Altura das pipas
A altura deverá ser tridimensional e fisicamente simulada.

Utilizar as coordenadas:
- X: posição horizontal.
- Y: profundidade do cenário.
- Z: altura real da pipa.

A altura deverá interferir na distância entre linhas e na possibilidade de cruzamento.

Duas linhas que se cruzam visualmente na projeção isométrica não devem ser consideradas em contato quando estiverem em alturas diferentes.

### Controle
Sistema híbrido.

O jogador deverá utilizar o mouse para direcionamento e teclado para administrar a linha e executar manobras.

### Visual
Pixel art moderno, com:
- Construções isométricas.
- Personagens pequenos.
- Pipas coloridas e facilmente identificáveis.
- Linhas finas e visíveis.
- Contornos definidos.
- Cenários com grama, casas, ruas e praças.
- Efeitos de vento e partículas.

# 3. TECNOLOGIAS OBRIGATÓRIAS

Utilizar preferencialmente:

| Tecnologia | Responsabilidade |
|---|---|
| TypeScript | Linguagem principal |
| PixiJS 8 | Renderização 2D |
| Vite | Ambiente de desenvolvimento |
| Node.js | Backend |
| Colyseus | Multiplayer e gerenciamento de salas |
| WebSocket | Comunicação em tempo real |
| XPBD | Simulação física das linhas |
| PostgreSQL | Persistência futura de dados |
| Vitest | Testes automatizados |

Não utilizar a renderização visual como substituta da física.

Não utilizar uma linha SVG ou uma curva de Bézier como representação física principal.

O motor físico deverá ser independente do PixiJS e capaz de executar testes sem renderização gráfica.

# 4. ARQUITETURA DO PROJETO

Utilizar arquitetura modular e, preferencialmente, monorepo com TypeScript.

Estrutura inicial:

linha-de-vento/
 
apps/
- client/
  - src/camera/
  - src/rendering/
  - src/sprites/
  - src/interface/
  - src/controls/
  - src/audio/
  - src/network/

- server/
  - src/rooms/
  - src/matchmaking/
  - src/services/
  - src/networking/
  - src/persistence/

packages/
- physics/
  - kite/
  - string/
  - collisions/
  - cutting/
  - wind/
  - math/

- game-core/
  - match/
  - scoring/
  - entities/

- shared/
  - types/
  - protocols/
  - constants/

assets/
- kites/
- characters/
- environment/
- effects/
- sounds/

tests/
- kite-physics/
- string-physics/
- line-collisions/
- cutting-system/
- multiplayer/

Cada módulo deverá possuir responsabilidade independente.

Evitar dependências circulares.

Não misturar cálculos físicos com elementos gráficos.

# 5. SISTEMA DE COORDENADAS E CÂMERA ISOMÉTRICA

Toda a física será calculada nas coordenadas do mundo, nunca nas coordenadas da tela.

A projeção visual deverá converter as coordenadas tridimensionais para a perspectiva isométrica.

Utilizar inicialmente:

screenX = (worldX - worldY) * scale

screenY = (worldX + worldY) * scale * 0.5 - worldZ * heightScale

Os parâmetros de projeção deverão ser configuráveis.

A câmera permanecerá fixa e deverá mostrar a arena inteira.

A renderização deverá respeitar:
- Ordem de profundidade.
- Altura dos objetos.
- Oclusão visual.
- Sombras.
- Camadas de cenário.
- Pipas e linhas.

Uma linha poderá passar visualmente sobre o telhado de uma construção sem que isso altere sua posição física.

# 6. MOTOR FÍSICO DAS PIPAS

Criar um módulo independente chamado KitePhysics.

Cada pipa deverá possuir:
- Posição tridimensional.
- Velocidade.
- Orientação.
- Massa.
- Área aerodinâmica.
- Coeficiente de sustentação.
- Coeficiente de arrasto.
- Estado de voo.
- Conexão com a linha.

Considerar as seguintes forças:

### Gravidade

F_gravity = massa * gravidade

A força atua no sentido negativo de Z.

### Vento e aerodinâmica

Calcular a velocidade relativa do ar:

V_relative = V_kite - V_wind

A pressão dinâmica:

q = 0.5 * airDensity * |V_relative|²

A intensidade da sustentação:

Lift = q * area * liftCoefficient

A intensidade do arrasto:

Drag = q * area * dragCoefficient

O vetor de sustentação deverá depender da orientação aerodinâmica da pipa.

O arrasto deverá atuar contra o movimento relativo do ar.

### Força da linha

A linha deverá transmitir força à pipa.

Quando a linha estiver tensionada, a pipa deverá responder à força exercida pela conexão.

Quando estiver frouxa, a pipa deverá possuir maior liberdade de deslocamento.

### Integração

Utilizar passo fixo de simulação.

Considerar inicialmente 60 ciclos físicos por segundo, com possibilidade de subpassos para melhorar a estabilidade.

Evitar alterações bruscas de posição ou velocidade.

# 7. MOTOR FÍSICO DA LINHA — PRIORIDADE MÁXIMA

Criar um módulo chamado StringPhysics.

A linha será representada por uma sequência de partículas físicas conectadas por restrições.

Não representar a linha apenas como uma reta entre carretel e pipa.

Cada linha deverá possuir:
- Comprimento total.
- Comprimento liberado.
- Quantidade de partículas.
- Posição de cada partícula.
- Velocidade.
- Massa por segmento.
- Elasticidade.
- Rigidez.
- Flexibilidade.
- Amortecimento.
- Tensão.
- Resistência máxima.
- Desgaste acumulado.
- Integridade.

### Simulação XPBD

Implementar Extended Position Based Dynamics.

Cada segmento deverá respeitar restrições de distância.

A restrição de comprimento deverá impedir que a linha ultrapasse sua extensão disponível.

Utilizar também restrições de flexão para produzir curvas naturais.

Considerar a compliance e o amortecimento para controlar a resposta física.

A linha deverá apresentar comportamentos diferentes conforme sua tensão.

**Linha frouxa:**
- Formação de barriga.
- Curvatura.
- Oscilação.
- Influência do vento.
- Menor transmissão de força.

**Linha tensionada:**
- Maior rigidez visual.
- Curvatura reduzida.
- Transmissão de força.
- Possibilidade de sobrecarga.

A linha deverá permanecer conectada ao carretel e à pipa enquanto não ocorrer rompimento.

O comprimento liberado deverá ser controlado pelos comandos do jogador.

# 8. SISTEMA DE CONTROLE HÍBRIDO

Implementar os seguintes controles iniciais:

| Controle | Ação |
|---|---|
| Mouse | Direcionar a pipa |
| W | Recolher linha |
| S | Soltar linha |
| A | Ajuste lateral esquerdo |
| D | Ajuste lateral direito |
| Espaço | Puxada rápida |
| Botão direito | Ajuste fino de direção |

O mouse não deverá teletransportar a pipa.

Ele deverá definir uma direção ou posição desejada para o sistema de controle físico.

O movimento deverá passar por um controlador que produz comandos limitados de orientação e força.

O jogador deverá conseguir:
- Direcionar a pipa.
- Aumentar ou diminuir a linha liberada.
- Controlar a tensão.
- Realizar puxadas.
- Corrigir a trajetória.
- Recuperar estabilidade após rajadas.

A puxada rápida deverá ter limite de intensidade e intervalo de recuperação.

Não implementar impulsos mágicos.

# 9. SISTEMA DE VENTO

Criar o módulo WindEngine.

O vento deverá existir como um campo vetorial compartilhado por todos os jogadores da partida.

Implementar:
- Vento constante.
- Rajadas.
- Mudanças de direção.
- Correntes ascendentes.
- Turbulências.
- Regiões protegidas.
- Influência de construções e obstáculos.

O vento deverá ser consultado pela posição tridimensional da pipa.

Utilizar interpolação entre regiões do mapa para evitar mudanças artificiais de direção.

O servidor deverá controlar as condições climáticas.

Todos os jogadores da mesma partida deverão experimentar o mesmo campo de vento.

# 10. SISTEMA DE COLISÃO ENTRE LINHAS

Criar o módulo LineCollisionEngine.

A colisão não deverá ser verificada apenas pela posição visual.

Calcular a menor distância entre segmentos tridimensionais.

Cada segmento deverá possuir um raio de colisão.

Utilizar colisão entre cápsulas ou segmentos com espessura.

O sistema deverá identificar:
- Distância mínima.
- Posição do contato.
- Segmento da primeira linha.
- Segmento da segunda linha.
- Velocidade relativa.
- Direção do deslizamento.
- Força normal de contato.

Utilizar broad phase espacial para evitar verificar todos os segmentos contra todos os outros segmentos.

Implementar testes para:
- Cruzamentos reais.
- Cruzamentos apenas visuais.
- Linhas paralelas.
- Contatos tangenciais.
- Linhas em alturas diferentes.
- Múltiplos contatos simultâneos.

# 11. SISTEMA DE DESGASTE E ROMPIMENTO

Criar o módulo CuttingSystem.

O simples contato entre duas linhas não deverá provocar rompimento.

O sistema deverá calcular o desgaste progressivo considerando:

1. Atrito.
2. Força normal.
3. Velocidade de deslizamento.
4. Ângulo de contato.
5. Resistência do material.
6. Duração do contato.

Utilizar como base:

FrictionPower = frictionCoefficient * normalForce * tangentialSpeed

Wear = wearCoefficient * FrictionPower * deltaTime

O coeficiente de desgaste deverá ser calibrável por material.

Acrescentar também proteção contra sobrecarga de tração:

Se a tensão exceder a resistência máxima, acumular dano por sobrecarga.

A linha deverá romper quando atingir o limite de integridade.

O sistema deverá permitir que linhas sejam danificadas progressivamente, sem cortes instantâneos irreais.

Após o rompimento:
- Desconectar a pipa do carretel.
- Interromper a transmissão de tensão.
- Preservar a velocidade atual.
- Aplicar forças aerodinâmicas.
- Permitir que a pipa continue voando.
- Simular a perda de estabilidade.
- Finalizar a rodada conforme as regras da partida.

# 12. MULTIPLAYER AUTORITATIVO

Utilizar Colyseus no servidor.

O servidor será a autoridade final sobre:
- Posição das pipas.
- Estado das linhas.
- Vento.
- Colisões.
- Desgaste.
- Rompimentos.
- Pontuação.
- Resultado da partida.

O cliente enviará comandos de controle, nunca resultados finais da física.

Implementar:
- Criação de salas.
- Entrada e saída de jogadores.
- Sincronização.
- Validação de comandos.
- Controle de sequência de mensagens.
- Interpolação.
- Tratamento de perda de conexão.
- Reconexão quando possível.

### Eventos de entrada

PLAYER_JOIN
PLAYER_LEAVE
PLAYER_READY
PLAYER_INPUT
PLAYER_REEL_IN
PLAYER_PAY_OUT
PLAYER_STEERING
PLAYER_QUICK_PULL
PLAYER_REQUEST_STATE

### Eventos do servidor

MATCH_CREATED
MATCH_STARTED
STATE_SNAPSHOT
WIND_UPDATED
LINE_CONTACT
LINE_DAMAGED
LINE_BROKEN
KITE_LOST
PLAYER_ELIMINATED
SCORE_UPDATED
MATCH_FINISHED
NETWORK_ERROR

Todas as mensagens deverão possuir versão de protocolo.

Os eventos deverão ter identificadores e timestamps ou ticks apropriados.

Validar os valores recebidos e limitar a frequência de comandos.

O servidor não deverá aceitar posições físicas arbitrárias enviadas pelo cliente.

### Frequências iniciais

- Física: 60 Hz.
- Renderização: conforme capacidade do dispositivo.
- Snapshots: 15 a 20 atualizações por segundo.
- Entradas: enviadas conforme mudança de comando, com proteção de frequência.

Utilizar interpolação no cliente para os jogadores remotos.

Previsão local poderá ser utilizada para melhorar a resposta dos controles, mas o servidor sempre será responsável pelo estado confirmado.

# 13. CENÁRIO E RENDERIZAÇÃO

Criar o primeiro cenário com:
- Uma praça.
- Casas.
- Telhados.
- Ruas.
- Grama.
- Árvores.
- Área aberta para combate.

O cenário deverá possuir estilo pixel art isométrico.

A câmera deverá permanecer fixa.

As pipas deverão ser visíveis acima dos edifícios, com altura demonstrada pela projeção e sombras.

As linhas deverão ser renderizadas com suavidade suficiente para não perder sua forma, preservando o estilo visual pixel art do jogo.

Priorizar a leitura visual das linhas sobre os detalhes do cenário.

Implementar inicialmente dois jogadores e posteriormente aumentar a capacidade.

# 14. ESTRUTURA DE TESTES

Criar testes automatizados para cada módulo.

### KitePhysics
- Sustentação.
- Gravidade.
- Arrasto.
- Vento.
- Estabilidade.
- Resposta à linha.

### StringPhysics
- Curvatura.
- Tensão.
- Comprimento.
- Elasticidade.
- Recolhimento.
- Soltura.

### LineCollisionEngine
- Colisão tridimensional.
- Distância entre segmentos.
- Contatos simultâneos.
- Ausência de falsos positivos.

### CuttingSystem
- Atrito.
- Desgaste progressivo.
- Sobre carga.
- Resistência.
- Rompimento.

### Multiplayer
- Dois jogadores.
- Entrada e saída de salas.
- Sincronização.
- Latência.
- Resultado consistente.
- Reconexão.

Criar também um modo de simulação automatizada, que permita executar testes físicos sem abrir o navegador.

# 15. ETAPAS OBRIGATÓRIAS DE IMPLEMENTAÇÃO

Não desenvolver tudo simultaneamente.

Executar na seguinte ordem:

### ETAPA 1 — Fundação
Criar o monorepo, configurar TypeScript, Vite, PixiJS, Node.js e estrutura de módulos.

Resultado: projeto inicia sem erros e possui arquitetura organizada.

### ETAPA 2 — Física de uma pipa
Implementar coordenadas 3D, gravidade, aerodinâmica, vento e controlador híbrido.

Resultado: uma pipa voa de maneira controlável.

### ETAPA 3 — Física da linha
Implementar partículas, restrições XPBD, elasticidade, comprimento, curvatura e tensão.

Resultado: a pipa possui uma linha física funcional.

### ETAPA 4 — Combate
Implementar uma segunda pipa e sua linha, detecção de colisão, atrito e desgaste.

Resultado: duas pipas conseguem disputar e romper linhas.

### ETAPA 5 — Renderização isométrica
Construir a praça, câmera fixa, pipas, linhas e efeitos.

Resultado: protótipo visual jogável.

### ETAPA 6 — Multiplayer
Implementar Colyseus, salas, sincronização e servidor autoritativo.

Resultado: dois jogadores conseguem disputar online.

### ETAPA 7 — Teste de escala
Expandir de dois para quatro e depois oito jogadores.

Resultado: avaliar estabilidade física, latência e desempenho.

### ETAPA 8 — Primeira arena
Implementar regras da partida, pontuação, interface e finalização da rodada.

Resultado: primeira versão completa do protótipo multiplayer.

# 16. CRITÉRIOS DE ACEITAÇÃO

Não considerar o protótipo concluído enquanto não conseguir demonstrar:

1. Uma pipa voando com comportamento físico.
2. Uma linha com curvatura real.
3. Controle de recolhimento e soltura.
4. Aumento e redução de tensão.
5. Duas pipas simultâneas.
6. Cruzamento físico em três dimensões.
7. Desgaste progressivo entre linhas.
8. Rompimento por atrito ou sobrecarga.
9. Funcionamento em câmera isométrica fixa.
10. Dois jogadores disputando online.
11. Resultado dos combates validado pelo servidor.
12. Testes automatizados dos módulos críticos.

# 17. REGRAS DE QUALIDADE DO DESENVOLVIMENTO

- Não criar funcionalidades falsas.
- Não utilizar valores aleatórios para substituir cálculos físicos.
- Não simular colisões apenas por aparência.
- Não utilizar linhas decorativas como linhas físicas.
- Não misturar lógica de renderização com física.
- Não colocar a autoridade do combate no cliente.
- Não implementar loja ou monetização nesta fase.
- Não antecipar sistemas de progressão antes da validação do protótipo.
- Não apagar funcionalidades existentes durante atualizações.
- Não criar módulos monolíticos.
- Documentar fórmulas, parâmetros e decisões técnicas.
- Criar testes para corrigir regressões.
- Manter o projeto executável em todas as etapas.

Todo parâmetro físico deverá ser configurável em arquivos de configuração, sem precisar alterar as fórmulas manualmente para realizar balanceamentos.

# 18. FORMA DE TRABALHO DO AGENTE

Trabalhe como engenheiro de software responsável pelo projeto.

Antes de implementar cada etapa:

1. Inspecione os arquivos existentes.
2. Verifique a arquitetura atual.
3. Identifique dependências e possíveis conflitos.
4. Defina os arquivos que serão criados ou modificados.
5. Implemente a etapa atual.
6. Execute os testes.
7. Corrija os erros encontrados.
8. Atualize a documentação.
9. Apresente o que foi implementado.
10. Informe o que ainda está pendente.

Não avançar para outra etapa quando houver falhas críticas na etapa anterior.

Não substituir a arquitetura definida por soluções simplificadas sem apresentar os motivos e solicitar autorização.

Ao concluir cada etapa, apresentar:
- Arquivos criados.
- Arquivos modificados.
- Funcionalidades implementadas.
- Testes executados.
- Resultados dos testes.
- Problemas conhecidos.
- Próxima etapa recomendada.

# OBJETIVO FINAL

Construir um jogo multiplayer de pipas no qual a física seja o principal diferencial.

A experiência deve fazer o jogador sentir que está controlando uma pipa real, administrando o vento e a tensão da linha.

As linhas devem se comportar como estruturas físicas flexíveis, com curvas, forças, colisões, atrito e rompimentos.

O combate precisa ser justo, consistente e validado pelo servidor.

A câmera será isométrica fixa, a altura das pipas será tridimensional e o visual será pixel art moderno.

**PRIORIDADE ABSOLUTA: VALIDAR A FÍSICA DE DUAS PIPAS E DUAS LINHAS ANTES DE CONSTRUIR O JOGO COMPLETO.**

Comece pela ETAPA 1. Não tente desenvolver todas as etapas em uma única execução.