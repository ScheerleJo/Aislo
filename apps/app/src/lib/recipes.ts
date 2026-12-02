import type { AddRecipeToListRequest, CreateRecipeRequest } from "@aislo/shared";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { api } from "./api";
import { listKey, productsKey } from "./list";

export const recipesKey = ["recipes"] as const;

export function useRecipes(query: string) {
  return useQuery({ queryKey: [...recipesKey, "list", query], queryFn: () => api.recipes(query) });
}

export function useRecipe(id: string | undefined) {
  return useQuery({
    queryKey: [...recipesKey, "detail", id],
    queryFn: () => api.recipe(id!),
    enabled: Boolean(id),
  });
}

/** Nach Änderungen an Rezepten: Sammlung und Liste neu laden. */
function useInvalidate() {
  const client = useQueryClient();
  return () => {
    void client.invalidateQueries({ queryKey: recipesKey });
    void client.invalidateQueries({ queryKey: listKey });
    void client.invalidateQueries({ queryKey: productsKey });
  };
}

export function usePreviewRecipe() {
  return useMutation({ mutationFn: (url: string) => api.previewRecipe(url) });
}

export function useCreateRecipe() {
  const invalidate = useInvalidate();
  return useMutation({ mutationFn: (input: CreateRecipeRequest) => api.createRecipe(input), onSuccess: invalidate });
}

export function useAddRecipeToList() {
  const invalidate = useInvalidate();
  return useMutation({
    mutationFn: ({ id, ...input }: AddRecipeToListRequest & { id: string }) => api.addRecipeToList(id, input),
    onSuccess: invalidate,
  });
}

export function useRemoveRecipeFromList() {
  const invalidate = useInvalidate();
  return useMutation({ mutationFn: (id: string) => api.removeRecipeFromList(id), onSuccess: invalidate });
}

export function useUpdateRecipe() {
  const invalidate = useInvalidate();
  return useMutation({
    mutationFn: ({ id, ...update }: { id: string; title?: string; tags?: string[]; saved?: boolean }) =>
      api.updateRecipe(id, update),
    onSuccess: invalidate,
  });
}

export function useDeleteRecipe() {
  const invalidate = useInvalidate();
  return useMutation({ mutationFn: (id: string) => api.deleteRecipe(id), onSuccess: invalidate });
}
