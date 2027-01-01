import './zod.ts';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { StrictMode } from 'react';
import { createRoot } from 'react-dom/client';
import { BrowserRouter, Route, Routes } from 'react-router';
import { Account } from './pages/account.tsx';
import { Agents } from './pages/admin/agents.tsx';
import { Conduct } from './pages/admin/conduct.tsx';
import { DisputePage } from './pages/admin/dispute.tsx';
import { Disputes } from './pages/admin/disputes.tsx';
import { Identity } from './pages/admin/identity.tsx';
import { Money } from './pages/admin/money.tsx';
import { Person } from './pages/admin/person.tsx';
import { AdminProduct } from './pages/admin/product.tsx';
import { AdminProducts } from './pages/admin/products.tsx';
import { Suggestions } from './pages/admin/suggestions.tsx';
import { FarmsToVerify } from './pages/agent/farms.tsx';
import { Story } from './pages/story.tsx';
import { RegisterFarmer } from './pages/agent/register.tsx';
import { Badge } from './pages/badge.tsx';
import { Listing } from './pages/buyer/listing.tsx';
import { Order } from './pages/buyer/order.tsx';
import { OrderForm } from './pages/buyer/order-form.tsx';
import { Orders } from './pages/buyer/orders.tsx';
import { Request } from './pages/buyer/request.tsx';
import { RequestForm } from './pages/buyer/request-form.tsx';
import { Requests } from './pages/buyer/requests.tsx';
import { Results } from './pages/buyer/results.tsx';
import { SearchForm } from './pages/buyer/search-form.tsx';
import { Bookings } from './pages/farmer/bookings.tsx';
import { Earnings } from './pages/farmer/earnings.tsx';
import { EditFarm } from './pages/farmer/farm.tsx';
import { Farms } from './pages/farmer/farms.tsx';
import { EditHarvest } from './pages/farmer/harvest-form.tsx';
import { Harvest } from './pages/farmer/harvest.tsx';
import { Harvests } from './pages/farmer/harvests.tsx';
import { Nearby } from './pages/farmer/nearby.tsx';
import { NearbyRequestPage } from './pages/farmer/nearby-request.tsx';
import { HarvestMapPage } from './pages/harvest-map.tsx';
import { Home } from './pages/home.tsx';
import { NotFound } from './pages/not-found.tsx';
import { Problem } from './pages/problem.tsx';
import { Products } from './pages/products.tsx';
import { Ratings } from './pages/ratings.tsx';
import { Rules } from './pages/rules.tsx';
import { SignIn } from './pages/sign-in.tsx';
import { SignUp } from './pages/sign-up.tsx';
import { Standing } from './pages/standing.tsx';
import { Layout } from './parts/layout.tsx';
import './styles.css';
import './text/index.ts';

const queries = new QueryClient({ defaultOptions: { queries: { retry: 1, staleTime: 60_000 } } });

const root = document.getElementById('root');
if (!root) throw new Error('The page has no root element.');

createRoot(root).render(
  <StrictMode>
    <QueryClientProvider client={queries}>
      <BrowserRouter>
        <Routes>
          <Route element={<Layout />}>
            <Route index element={<Home />} />
            <Route path="sign-in" element={<SignIn />} />
            <Route path="sign-up" element={<SignUp />} />
            <Route path="account" element={<Account />} />
            <Route path="products" element={<Products />} />
            <Route path="admin/products" element={<AdminProducts />} />
            <Route path="admin/products/:id" element={<AdminProduct />} />
            <Route path="admin/suggestions" element={<Suggestions />} />
            <Route path="farms" element={<Farms />} />
            <Route path="farms/new" element={<EditFarm />} />
            <Route path="farms/:id" element={<EditFarm />} />
            <Route path="harvests" element={<Harvests />} />
            <Route path="harvests/new" element={<EditHarvest />} />
            <Route path="harvests/:id" element={<Harvest />} />
            <Route path="harvests/:id/change" element={<EditHarvest />} />
            <Route path="orders" element={<Orders />} />
            <Route path="orders/new" element={<OrderForm />} />
            <Route path="orders/:id" element={<Order />} />
            <Route path="requests" element={<Requests />} />
            <Route path="requests/new" element={<RequestForm />} />
            <Route path="requests/:id" element={<Request />} />
            <Route path="nearby" element={<Nearby />} />
            <Route path="nearby/:id" element={<NearbyRequestPage />} />
            <Route path="bookings" element={<Bookings />} />
            <Route path="earnings" element={<Earnings />} />
            <Route path="badge" element={<Badge />} />
            <Route path="standing" element={<Standing />} />
            <Route path="ratings" element={<Ratings />} />
            <Route path="problems/:id" element={<Problem />} />
            <Route path="admin/disputes" element={<Disputes />} />
            <Route path="admin/disputes/:id" element={<DisputePage />} />
            <Route path="agent/register" element={<RegisterFarmer />} />
            <Route path="agent/farms" element={<FarmsToVerify />} />
            <Route path="admin/agents" element={<Agents />} />
            <Route path="admin/identity" element={<Identity />} />
            <Route path="admin/conduct" element={<Conduct />} />
            <Route path="admin/people/:id" element={<Person />} />
            <Route path="admin/money" element={<Money />} />
            <Route path="harvest-map" element={<HarvestMapPage />} />
            <Route path="search" element={<SearchForm />} />
            <Route path="search/results" element={<Results />} />
            <Route path="listings/:id" element={<Listing />} />
            <Route path="demo" element={<Story />} />
            <Route path="rules" element={<Rules />} />
            <Route path="*" element={<NotFound />} />
          </Route>
        </Routes>
      </BrowserRouter>
    </QueryClientProvider>
  </StrictMode>,
);
