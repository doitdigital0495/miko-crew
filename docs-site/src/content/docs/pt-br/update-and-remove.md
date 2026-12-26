---
title: Atualizar e remover o Miko Crew
description: Como cada tipo de instalação recebe uma nova versão estável e como remover o Miko Crew mantendo seu trabalho salvo.
---

O Miko Crew procura uma nova versão estável a cada poucas horas.
Procurar não baixa nada, e nada é instalado até você escolher.
Uma atualização mantém seu trabalho salvo.

## Quando sai uma nova versão {#when-a-new-version-is-out}

Um botão redondo com uma seta para baixo aparece no canto superior direito da janela.
Pare o ponteiro sobre ele para ler “Atualização disponível” e o número da nova versão, e aperte-o para ver o que fazer em seguida.
Ajustes → **Geral** mostra o mesmo, em **Versão**.

Para verificar você mesmo, use qualquer uma destas opções:

- **Verificar atualizações** em **Versão**, em Ajustes → **Geral**.
- **Verificar atualizações** na busca de comandos.
- No Mac, **Verificar Atualizações…** no menu Miko Crew.

O que fazer em seguida depende de como você instalou o Miko Crew.

## Uma cópia para Mac da página de downloads {#a-mac-copy-from-the-downloads-page}

1. Aperte **Atualizar e reiniciar**.
2. O Miko Crew baixa a nova versão e verifica o checksum e a assinatura da Apple dela.
3. Ele salva o trabalho da sua tripulação.
   O trabalho em andamento termina primeiro o que está rodando, então nada se perde.
4. O Miko Crew reinicia na nova versão e retoma o trabalho que a atualização pausou.

Enquanto ele espera pelo trabalho em andamento, **Atualizar mais tarde** deixa a atualização para quando você a escolher de novo.
Seu trabalho continua.

Se ainda houver trabalho rodando depois de 2 minutos, o Miko Crew o para onde está e atualiza.
Esse trabalho continua depois do reinício.

Se o Miko Crew não conseguir terminar de reiniciar, o botão mostra **Reiniciar**.
Aperte-o de novo quando o trabalho em andamento parar.

O Miko Crew só se atualiza a partir de Aplicativos.
Se ele estiver rodando a partir da imagem de disco, arraste-o para Aplicativos, ejete a imagem de disco e abra a cópia em Aplicativos.

## Uma cópia para Mac do Homebrew {#a-mac-copy-from-homebrew}

Uma cópia que você instalou com o Homebrew é atualizada pelo Homebrew.
O aviso mostra o comando, com **Copiar comando**:

```sh wrap
brew update && brew upgrade --cask infinitary-labs/tap/infinitary
```

Execute-o no Terminal.
O Homebrew fecha o Miko Crew enquanto o substitui, então abra o Miko Crew de novo quando ele terminar.

## Linux {#linux}

- **Ubuntu, Debian, Fedora e openSUSE**, a partir do pacote .deb ou .rpm: aperte **Instalar**.
  O Miko Crew baixa a nova versão, verifica-a, salva o trabalho da sua tripulação e pede sua senha, depois inicia de novo.
  Para ele parar de pedir sua senha, marque uma vez **A partir de agora, instalar atualizações sem senha** ao lado de **Instalar**.
  Sua senha é pedida só essa vez, e as próximas atualizações são instaladas sem senha, também a partir de outro computador e em um computador que você adicionou.
  Em um computador sem tela, execute uma vez em um terminal lá a linha que Ajustes → **Geral** mostra em **Versão**, com **Copiar linha**.
  **Desativar** em **Versão** volta a pedir a senha a partir da próxima atualização, e remover o Miko Crew remove a permissão.
- **Um AppImage**: aperte **Instalar**.
  O Miko Crew substitui o arquivo AppImage pela nova versão e inicia de novo, sem senha.
  Ele precisa poder alterar a pasta em que o AppImage está.
- **Arch, Omarchy e NixOS** são atualizados pelo próprio gerenciador de pacotes.
  O aviso mostra o comando, com **Copiar comando**; execute-o em um terminal.

Se a instalação não puder terminar, nada muda e o trabalho da sua tripulação continua.
O aviso então mostra um comando que instala a mesma versão manualmente.

## Windows {#windows}

1. Aperte **Atualizar e reiniciar**.
2. O Miko Crew baixa o novo instalador, verifica o checksum dele e salva o trabalho da sua tripulação.
3. O Miko Crew fecha, o instalador o substitui e o Miko Crew abre de novo na nova versão.

Se a instalação não puder terminar, nada muda e o trabalho da sua tripulação continua.

## Estável ou alfa {#stable-or-alpha}

Ajustes → **Geral** tem uma linha **Canal de atualização** em **Versão** em uma cópia de Mac da página de downloads, no Windows e no Linux a partir do pacote .deb ou .rpm ou de um AppImage.
**Estável** segue as versões publicadas, e **Alfa** inclui versões antecipadas.
Trocar de canal nunca instala uma versão mais antiga: em uma alfa mais nova que a última estável, **Estável** espera a próxima estável.
Uma cópia do Homebrew, Arch, Omarchy ou NixOS segue o canal que o pacote dela instalou.

## Seus outros computadores e seu celular {#your-other-computers-and-your-phone}

Um computador que você adicionou é atualizado a partir do computador onde fica o seu imediato.
Quando ele se conecta em uma versão mais antiga, recebe sozinho a versão desse computador.
O trabalho em andamento dele é salvo primeiro e continua depois.
Quando ele não consegue se atualizar sozinho, por exemplo porque a atualização pede uma senha lá, um cartão pergunta a você.
Um computador Ubuntu ou Fedora cujas atualizações são instaladas sem senha, como em Linux acima, se atualiza sozinho.
Até ele ser atualizado, uma tarefa que precisa da versão mais nova lá espera: ela continua aberta, a Atividade diz uma vez que ela espera a atualização desse computador, e ela continua sozinha assim que ele for atualizado.
Em Ajustes → **Dispositivos**, um computador em outra versão mostra **Igualar** na linha dele.
Aperte para levar esse computador à versão do computador onde seu imediato mora, seja ela mais nova ou mais antiga.

O app aberto em um computador que controla o seu imediato segue a mesma versão.
Quando ele é mais antigo, obtém essa versão sozinho e reinicia nela quando ninguém o estiver usando lá.
A linha dele em Ajustes → **Dispositivos** diz até onde ele chegou, e **Atualizar app** obtém a versão na hora.
As palavras digitadas lá e ainda não enviadas seguram o reinício até serem enviadas ou apagadas.
Uma cópia do Homebrew executa a atualização do Homebrew assim que o Homebrew oferece essa versão, e um AppImage substitui o próprio arquivo.
Em um PC com Windows, o trabalho mantém a própria cópia do Miko Crew, separada do app instalado, desde a primeira atualização; depois, o app nesse PC executa o instalador, e esse trabalho continua rodando.
Quando esse app não consegue se atualizar sozinho, como uma cópia de um pacote .deb ou .rpm, que pede uma senha, a linha dele e um cartão dizem o que fazer lá.

Em um computador que controla o seu imediato, as atualizações começam no computador onde fica o seu imediato, já que todos os outros computadores seguem depois a versão dele.
No fim de Ajustes → **Geral**, a área de atualização começa com a linha desse computador, marcada **Imediato**: a versão dele, em que pé está a atualização e quando ele verificou pela última vez.
**Verificar atualizações** ao lado verifica agora para esse computador, assim como **Verificar atualizações** na busca de comandos, **Verificar Atualizações…** no menu Miko Crew e o botão redondo no canto superior direito.
Quando ele tiver uma atualização pronta, aperte **Atualizar** seguido do nome dele.
O Miko Crew verifica mais uma vez e então pergunta primeiro: ele nomeia a versão, os computadores que o seguem, o trabalho em andamento que termina antes do reinício e diz que alguém precisa estar nesse computador se a nova versão não iniciar.
Enquanto esse trabalho é salvo, **Atualizar mais tarde** deixa a atualização para depois.
Abaixo dela, uma linha para cada um dos seus outros computadores mostra a versão dele e até onde ele já seguiu; o computador em que você está é marcado **Este computador**, e um computador que precisa de você lá oferece **Abrir Dispositivos**.
No computador em que você está, **Canal de atualização** define o canal do computador onde fica o seu imediato, que todos os outros computadores seguem.
O computador em que você está nunca oferece nem instala uma versão mais nova que a do computador onde fica o seu imediato.
Seu celular também pode verificar essa atualização e iniciá-la, depois de perguntar a você primeiro.
Veja [Seus outros computadores](/pt-br/your-other-computers/) e [iPhone e iPad](/pt-br/iphone-and-ipad/).

## Remover o Miko Crew {#remove-miko-crew}

Remover o app deixa seu trabalho salvo no lugar, então instalar o Miko Crew de novo retoma de onde você parou.
Se o computador de onde você o remove roda trabalho para outro, aperte **Sair** em Ajustes → **Dispositivos** primeiro.

- **Uma cópia para Mac da página de downloads**: feche o Miko Crew e mova-o de Aplicativos para o Lixo.
- **Uma cópia para Mac do Homebrew**: execute `brew uninstall --cask infinitary` no Terminal.
  Nunca acrescente `--zap`: isso exclui seu trabalho salvo.
- **Linux**: remova o pacote com o instalador de programas ou o gerenciador de pacotes que você usou para instalá-lo.
  Para um AppImage, exclua o arquivo.
- **Windows**: em Configurações do Windows → **Aplicativos** → **Aplicativos instalados**, escolha **Desinstalar** no menu do Miko Crew.

Seu trabalho salvo fica em `~/Library/Application Support/infinitary` no Mac, em `~/.config/infinitary` no Linux e em `%APPDATA%\infinitary` no Windows.

### O que exclui seu trabalho salvo {#what-deletes-your-saved-work}

Estes excluem essa pasta, e o que o Miko Crew guardava nela vai junto:

- `brew uninstall --zap`.
- Um app desinstalador que também remove os arquivos de suporte de um app.
- Mover a própria pasta para o Lixo, ou excluí-la.
- **Redefinir o Miko Crew**, que existe para recomeçar do zero: veja [Redefinir o Miko Crew](#reset-miko-crew).

Em um computador que roda trabalho para outro, essa pasta guarda a chave do próprio computador, as cópias de trabalho dele e os arquivos das tarefas dele.
Sem ela, o computador entra de novo como uma entrada nova, e o trabalho que ele ainda não tinha trazido fica perdido.
Veja [Um computador aparece duas vezes](/pt-br/troubleshooting/#a-computer-is-listed-twice).

## Redefinir o Miko Crew {#reset-miko-crew}

**Redefinir o Miko Crew**, uma linha em Ajustes → **Geral**, deixa o Miko Crew no computador que você está usando como estava logo depois de instalado, e mantém o app.
Ele apaga tudo o que o Miko Crew guarda nesse computador, incluindo tarefas, logins, Segredos, ajustes e dispositivos pareados.
Os projetos nas suas próprias pastas mantêm todos os arquivos e commits.
Para apagar só as tarefas, use **Excluir dados das tarefas**, a linha acima dela.

1. Aperte **Redefinir**.
   O Miko Crew diz o que apaga e quantas tarefas abertas param.
2. Aperte **Redefinir o Miko Crew**, ou **Manter tudo** para não mudar nada.
3. Confirme que é você do jeito que seu computador pedir, por exemplo com Touch ID ou sua senha.
4. O Miko Crew encerra e depois abre na tela de boas-vindas, como se tivesse acabado de ser instalado.

Um computador que roda trabalho para outro sai desse outro como parte da redefinição.
Em um computador que controla o seu imediato, a linha redefine o Miko Crew nos dois computadores: este e o computador onde fica o seu imediato.
Se aquele computador não responder, nada é redefinido em nenhum dos dois.

Quando o Miko Crew não consegue abrir, você ainda pode redefini-lo: veja [O Miko Crew não conseguiu iniciar](/pt-br/troubleshooting/#miko-crew-could-not-start).
