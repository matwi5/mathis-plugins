# Lancer le consultant

Le mode d'emploi de la règle « Demander l'avis du consultant à trois moments » (`config/rules/general.md`), qui dit quand demander son avis et quoi en faire. Lu par la discussion juste avant de lancer le consultant (`~/.claude/plugins/marketplaces/mathis-plugins/config/reference/consultant.md` une fois installé).

Le consultant est le spécialiste `agents:consultant`, en lecture seule : son prompt donne le chemin d'un fichier de consignes, qui nomme la question, les fichiers à lire en entier (le texte, le fichier de décisions, le ticket, le diff) et ce que l'utilisateur a déjà tranché, sans résumé de la discussion.

Sans cet agent (plugin `agents` absent ou pas encore installé), un `general-purpose` le remplace, avec le même fichier de consignes et la consigne de ne rien écrire, le modèle et l'effort passés à l'appel : ceux du rôle « Consultant », ou « Consultant, depuis une discussion sur Sonnet » quand elle tourne sur Sonnet ou Haiku (la note du réglage de flow-board, sinon `config/reference/modeles-par-role.md`).

Seule une discussion le lance : ni un spécialiste, ni le consultant lui-même. Un lancement qui échoue se réessaie une fois ; au second échec, la discussion relit elle-même et le dit.
