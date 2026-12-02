/**
 * Retour de « Se connecter avec Apple » sur Android : le navigateur rouvre l'appli par worldsofttransfer://auth/apple?id_token=…
 * Ce lien est lu directement par le code de connexion ; on l'empêche donc de devenir une « page introuvable » en
 * renvoyant vers l'accueil, qui redirige selon l'état de la session.
 */
export function redirectSystemPath({ path }: { path: string; initial: boolean }): string {
  return path.includes("auth/apple") ? "/" : path;
}
