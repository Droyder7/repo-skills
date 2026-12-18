import { defineProvider, object, secrets, string } from "apps";

// GitHub personal access token (classic with "repo" scope for private repos, or a
// fine-grained token with Contents: Read). Only used for repositories that are not public.
// The token is sent only to github.com and codeload.github.com.
export const github = defineProvider({
  name: "GitHub (repo-skills)",
  hosts: ["github.com", "codeload.github.com"],
  auth: {
    token: secrets({
      label: "Personal access token",
      guide:
        "Create a token at https://github.com/settings/tokens with read access to the private repositories that hold your skills. It is only sent to github.com and codeload.github.com.",
      fields: object({
        token: string({ minLength: 1, title: "GitHub token" }),
      }),
    }),
  },
});
