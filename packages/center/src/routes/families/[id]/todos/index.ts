import { Elysia } from 'elysia';

import { todoIdRoute } from './[todoId].route';
import { todoListRoutes } from './lists.route';
import { todoCrudRoutes } from './todos.route';

export const todoRoutes = new Elysia().use(todoListRoutes).use(todoCrudRoutes).use(todoIdRoute);
