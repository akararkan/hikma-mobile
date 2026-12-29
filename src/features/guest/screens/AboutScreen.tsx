/* /about (a link from outside) opens the in-app About page. */
import React from 'react'
import { Redirect } from 'expo-router'
export default function AboutScreen() { return <Redirect href="/settings/about" /> }
